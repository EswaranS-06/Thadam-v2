import {describe, expect, it} from 'vitest';
import {
  computeSha256Hex,
  exportTasksHistoryToCsv,
  exportTransactionsToCsv,
  formatSha256Manifest,
  verifyCsvChecksum,
} from '../csv';
import {decryptBackupPayload, encryptBackupPayload, hashPin, verifyPin} from '../crypto';
import {ThadamDb, uid} from '../db';
import {
  computeTransactionStatistics,
  filterTransactionsByInsightsQuery,
  getIndianFiscalYearBoundsUtc,
} from '../insights';
import {parseStatementText, suggestCategoryFromNote} from '../importers';
import {
  computeAccountBalancePaise,
  computeIncomeExpenseSummary,
  convertMinorCurrency,
  evaluateMoneyExpression,
  formatMinorCurrency,
  formatPaiseInr,
  parseInrToPaise,
  parseMoneyAmountToMinor,
} from '../money';
import {
  computeNextRepeatUtc,
  evaluateMovedAndLateness,
  getLocalDateParts,
  getLocalDayBoundsUtc,
  getLocalMonthBoundsUtc,
  localDateTimeToUtcMs,
  parseQuickTaskShorthand,
} from '../time';
import type {Account, Category, ExchangeRate, Profile, Project, Task, TimeLog, Transaction} from '../types';

describe('Money (Integer Paise)', () => {
  it('parses INR strings without floating-point drift', () => {
    expect(parseInrToPaise('19.99')).toBe(1999);
    expect(parseInrToPaise('₹1,25,400.50')).toBe(12540050);
    expect(parseInrToPaise('-40.5')).toBe(-4050);
    expect(parseInrToPaise('500')).toBe(50000);
  });

  it('formats paise in Indian rupee notation', () => {
    expect(formatPaiseInr(12540050)).toBe('₹1,25,400.50');
    expect(formatPaiseInr(-45000)).toBe('-₹450.00');
    expect(formatPaiseInr(0, {showPlus: true})).toBe('₹0.00');
  });

  it('never counts transfers or adjustments as income or expense', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        profileId: 'p1',
        type: 'income',
        amountPaise: 500000,
        accountId: 'bank',
        toAccountId: null,
        categoryId: null,
        occurredUtc: 1000,
        note: 'Pay',
        tags: [],
        templateId: null,
        createdAtUtc: 1000,
      },
      {
        id: '2',
        profileId: 'p1',
        type: 'expense',
        amountPaise: 120000,
        accountId: 'upi',
        toAccountId: null,
        categoryId: null,
        occurredUtc: 2000,
        note: 'Food',
        tags: [],
        templateId: null,
        createdAtUtc: 2000,
      },
      {
        id: '3',
        profileId: 'p1',
        type: 'transfer',
        amountPaise: 200000,
        accountId: 'bank',
        toAccountId: 'upi',
        categoryId: null,
        occurredUtc: 3000,
        note: 'Topup',
        tags: [],
        templateId: null,
        createdAtUtc: 3000,
      },
      {
        id: '4',
        profileId: 'p1',
        type: 'adjustment',
        amountPaise: 15000,
        accountId: 'cash',
        toAccountId: null,
        categoryId: null,
        occurredUtc: 4000,
        note: 'Counted purse',
        tags: [],
        templateId: null,
        createdAtUtc: 4000,
      },
    ];

    const summary = computeIncomeExpenseSummary(txs);
    expect(summary.incomePaise).toBe(500000);
    expect(summary.expensePaise).toBe(120000);
    expect(summary.netPaise).toBe(380000);
    expect(summary.transferVolumePaise).toBe(200000);
    expect(computeAccountBalancePaise(0, txs, 'bank')).toBe(300000);
    expect(computeAccountBalancePaise(0, txs, 'upi')).toBe(80000);
    expect(computeAccountBalancePaise(0, txs, 'cash')).toBe(15000);
  });
});

describe('Dates, Timezones, Midnight, Moved Time & Repeats', () => {
  it('measures lateness against moved time and reports moved delta', () => {
    const t400 = localDateTimeToUtcMs({year: 2026, month: 6, day: 10, hour: 16, minute: 0}, 'Asia/Kolkata');
    const t415 = t400 + 15 * 60_000;
    const verdictOnTime = evaluateMovedAndLateness(t400, t415, t415);
    expect(verdictOnTime.status).toBe('on_time');
    expect(verdictOnTime.statusLabel).toBe('On time');
    expect(verdictOnTime.movedLabel).toBe('moved 15 min later');

    const t430 = t415 + 15 * 60_000;
    const verdictLate = evaluateMovedAndLateness(t400, t415, t430);
    expect(verdictLate.status).toBe('late');
    expect(verdictLate.latenessMinutes).toBe(15);
  });

  it('handles midnight boundaries accurately in Asia/Kolkata and America/Los_Angeles', () => {
    const istLate = localDateTimeToUtcMs({year: 2026, month: 3, day: 15, hour: 23, minute: 50}, 'Asia/Kolkata');
    const bounds = getLocalDayBoundsUtc(istLate, 'Asia/Kolkata');
    expect(bounds.dateKey).toBe('2026-03-15');
    expect(istLate).toBeGreaterThanOrEqual(bounds.startUtc);
    expect(istLate).toBeLessThanOrEqual(bounds.endUtc);

    const monthBounds = getLocalMonthBoundsUtc(istLate, 'Asia/Kolkata');
    expect(monthBounds.monthKey).toBe('2026-03');
    expect(getLocalDateParts(monthBounds.endUtc, 'Asia/Kolkata').day).toBe(31);
  });

  it('clamps month-end repeats across non-leap and leap February', () => {
    const jan31_2025 = localDateTimeToUtcMs({year: 2025, month: 1, day: 31, hour: 9, minute: 0}, 'Asia/Kolkata');
    const feb2025 = computeNextRepeatUtc(jan31_2025, 'monthly', 'Asia/Kolkata')!;
    const p2025 = getLocalDateParts(feb2025, 'Asia/Kolkata');
    expect([p2025.year, p2025.month, p2025.day]).toEqual([2025, 2, 28]);

    const jan31_2024 = localDateTimeToUtcMs({year: 2024, month: 1, day: 31, hour: 9, minute: 0}, 'Asia/Kolkata');
    const feb2024 = computeNextRepeatUtc(jan31_2024, 'monthly', 'Asia/Kolkata')!;
    const p2024 = getLocalDateParts(feb2024, 'Asia/Kolkata');
    expect([p2024.year, p2024.month, p2024.day]).toEqual([2024, 2, 29]);

    const febEndNext = computeNextRepeatUtc(feb2025, 'month_end', 'Asia/Kolkata')!;
    const pMar = getLocalDateParts(febEndNext, 'Asia/Kolkata');
    expect([pMar.year, pMar.month, pMar.day]).toEqual([2025, 3, 31]);
  });

  it('skips weekends on weekday repeats', () => {
    // 2026-05-01 is Friday
    const fri = localDateTimeToUtcMs({year: 2026, month: 5, day: 1, hour: 10, minute: 0}, 'Asia/Kolkata');
    const next = computeNextRepeatUtc(fri, 'weekdays', 'Asia/Kolkata')!;
    const parts = getLocalDateParts(next, 'Asia/Kolkata');
    expect(parts.day).toBe(4); // Monday May 4
    expect(parts.weekday).toBe(1);
  });

  it('parses quick task shorthand cleanly', () => {
    const p = parseQuickTaskShorthand('Pay electricity bill #Home @bills @urgent ~15m !high');
    expect(p.title).toBe('Pay electricity bill');
    expect(p.projectHint).toBe('Home');
    expect(p.tags).toEqual(['bills', 'urgent']);
    expect(p.estimateMinutes).toBe(15);
    expect(p.priority).toBe('high');
  });
});

describe('SQLite Database, Single Timer & Encrypted Backup/Restore', () => {
  it('enforces single active timer and logs prior timer when switching', async () => {
    const db = await ThadamDb.createInMemoryForTest();
    const profileId = db.getSettings().activeProfileId;
    const t1 = {
      id: uid('tsk'),
      profileId,
      projectId: null,
      title: 'Task 1',
      notes: '',
      priority: 'medium' as const,
      status: 'todo' as const,
      tags: [],
      estimateMinutes: 30,
      dueUtc: null,
      originalStartUtc: null,
      plannedStartUtc: null,
      plannedEndUtc: null,
      repeatRule: 'none' as const,
      completedUtc: null,
      createdAtUtc: 1000,
      updatedAtUtc: 1000,
    };
    const t2 = {...t1, id: uid('tsk'), title: 'Task 2'};
    db.upsertTask(t1);
    db.upsertTask(t2);

    db.startSingleTimer(
      {
        profileId,
        taskId: t1.id,
        startedUtc: 10_000,
        mode: 'stopwatch',
        pomodoroPhase: 'work',
        pomodoroMinutes: 25,
        breakMinutes: 5,
      },
      10_000
    );
    expect(db.getActiveTimer()?.taskId).toBe(t1.id);

    // Starting t2 must stop & log t1 (60s)
    const logged = db.startSingleTimer(
      {
        profileId,
        taskId: t2.id,
        startedUtc: 70_000,
        mode: 'pomodoro',
        pomodoroPhase: 'work',
        pomodoroMinutes: 25,
        breakMinutes: 5,
      },
      70_000
    );
    expect(logged?.durationSeconds).toBe(60);
    expect(db.getActiveTimer()?.taskId).toBe(t2.id);
    expect(db.getTimeLogs(profileId).length).toBe(1);
  });

  it('encrypts, decrypts, restores bundle and rejects wrong passphrases', async () => {
    const db1 = await ThadamDb.createInMemoryForTest();
    db1.seedSampleFamilyData();
    const origBundle = db1.exportBundle();
    expect(origBundle.transactions.length).toBeGreaterThan(0);

    const envelope = await encryptBackupPayload(JSON.stringify(origBundle), 'thadam-family-key');
    await expect(decryptBackupPayload(envelope, 'wrong-pass')).rejects.toThrow();

    const plain = await decryptBackupPayload(envelope, 'thadam-family-key');
    const parsedBundle = JSON.parse(plain);

    const db2 = await ThadamDb.createInMemoryForTest();
    db2.importBundle(parsedBundle);
    const restoredBundle = db2.exportBundle();
    expect(restoredBundle.transactions.length).toBe(origBundle.transactions.length);
    expect(restoredBundle.tasks.length).toBe(origBundle.tasks.length);

    const {hashB64, saltB64} = await hashPin('2468');
    expect(await verifyPin('2468', hashB64, saltB64)).toBe(true);
    expect(await verifyPin('0000', hashB64, saltB64)).toBe(false);
  });

  it('queries and summarizes 10,000 ledger records well under 200 ms', async () => {
    const db = await ThadamDb.createInMemoryForTest();
    const profileId = db.getSettings().activeProfileId;
    db.db.run('BEGIN TRANSACTION');
    for (let i = 0; i < 10_000; i++) {
      db.db.run(
        `INSERT INTO transactions (id, profile_id, type, amount_paise, account_id, to_account_id, category_id, occurred_utc, note, tags_json, template_id, created_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`tx_${i}`, profileId, i % 5 === 0 ? 'income' : 'expense', 10050 + i, 'acc_1', null, null, 1_700_000_000_000 + i * 1000, 'Item', '[]', null, 1_700_000_000_000]
      );
    }
    db.db.run('COMMIT');

    const start = performance.now();
    const rows = db.getTransactions(profileId);
    const summary = computeIncomeExpenseSummary(rows);
    const elapsedMs = performance.now() - start;

    expect(rows.length).toBe(10_000);
    expect(summary.incomePaise).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(200);
  });
});

describe('CSV Export & SHA-256 Checksum Verification', () => {
  it('exports transactions and task history safely while preserving negative numbers', async () => {
    const profiles: Profile[] = [{id: 'p1', name: 'Amma', color: '#15803D', createdAtUtc: 1000}];
    const accounts: Account[] = [
      {
        id: 'acc1',
        profileId: 'p1',
        name: 'Cash Purse',
        kind: 'cash',
        openingBalancePaise: 100000,
        currency: 'INR',
        archived: false,
        createdAtUtc: 1000,
      },
    ];
    const categories: Category[] = [
      {id: 'cat1', profileId: 'p1', parentId: null, kind: 'expense', name: 'Groceries', color: '#15803D', sortOrder: 1},
    ];
    const txs: Transaction[] = [
      {
        id: 'tx1',
        profileId: 'p1',
        type: 'adjustment',
        amountPaise: -45000,
        accountId: 'acc1',
        toAccountId: null,
        categoryId: 'cat1',
        occurredUtc: Date.UTC(2026, 5, 10, 8, 30),
        note: '=SUM(A1:A5)',
        tags: ['audit'],
        templateId: null,
        createdAtUtc: Date.UTC(2026, 5, 10, 8, 30),
      },
    ];

    const txCsv = exportTransactionsToCsv(txs, accounts, categories, profiles);
    expect(txCsv).toContain('Profile,Transaction ID,Date (ISO UTC),Type,Amount (INR),Amount (Paise)');
    expect(txCsv).toContain('-450.00,-45000');
    expect(txCsv).toContain("'=SUM(A1:A5)");

    const projects: Project[] = [{id: 'prj1', profileId: 'p1', name: 'Home', color: '#15803D', archived: false}];
    const orig = Date.UTC(2026, 5, 10, 10, 30);
    const moved = orig + 15 * 60_000;
    const tasks: Task[] = [
      {
        id: 'tsk1',
        profileId: 'p1',
        projectId: 'prj1',
        title: '+Pay EB bill',
        notes: 'Check meter reading',
        priority: 'high',
        status: 'done',
        tags: ['bills'],
        estimateMinutes: 20,
        dueUtc: null,
        originalStartUtc: orig,
        plannedStartUtc: moved,
        plannedEndUtc: moved + 20 * 60_000,
        repeatRule: 'monthly',
        completedUtc: moved + 25 * 60_000,
        createdAtUtc: orig - 3600_000,
        updatedAtUtc: moved + 25 * 60_000,
      },
    ];
    const logs: TimeLog[] = [
      {
        id: 'log1',
        profileId: 'p1',
        taskId: 'tsk1',
        startedUtc: moved,
        endedUtc: moved + 900_000,
        durationSeconds: 900,
        source: 'stopwatch',
      },
    ];

    const taskCsv = exportTasksHistoryToCsv(tasks, projects, logs, profiles);
    expect(taskCsv).toContain('Profile,Task ID,Title,Project,Status,Priority,Estimate (Min),Tracked (Min),Sessions');
    expect(taskCsv).toContain("'+Pay EB bill,Home,done,high,20,15,1,bills,monthly");
    expect(taskCsv).toContain('On time,moved 15 min later');

    const txHash = await computeSha256Hex(txCsv);
    const taskHash = await computeSha256Hex(taskCsv);
    expect(txHash).toMatch(/^[a-f0-9]{64}$/);
    expect(taskHash).toMatch(/^[a-f0-9]{64}$/);

    const manifest = formatSha256Manifest([
      {filename: 'thadam-transactions.csv', sha256: txHash},
      {filename: 'thadam-tasks.csv', sha256: taskHash},
    ]);

    const okTx = await verifyCsvChecksum(txCsv, txHash);
    expect(okTx.valid).toBe(true);

    const okTaskFromManifest = await verifyCsvChecksum(taskCsv, manifest, 'thadam-tasks.csv');
    expect(okTaskFromManifest.valid).toBe(true);
    expect(okTaskFromManifest.expectedHex).toBe(taskHash);

    const tampered = await verifyCsvChecksum(`${taskCsv}\nextra`, manifest, 'thadam-tasks.csv');
    expect(tampered.valid).toBe(false);
    expect(tampered.actualHex).not.toBe(tampered.expectedHex);
  });
});

describe('Safe Math Parser, Multi-Currency FX & Soft-Delete Recovery', () => {
  it('evaluates safe arithmetic expressions without eval and rejects unsafe input', () => {
    expect(evaluateMoneyExpression('120+35*2')).toBe(190);
    expect(parseMoneyAmountToMinor('120+35*2', 'INR')).toBe(19000);
    expect(parseMoneyAmountToMinor('(100 + 50) / 2', 'INR')).toBe(7500);
    expect(parseMoneyAmountToMinor('500', 'JPY')).toBe(500);
    expect(formatMinorCurrency(500, 'JPY')).toBe('¥500');
    expect(() => evaluateMoneyExpression('10/0')).toThrow();
    expect(() => evaluateMoneyExpression('process.exit(1)')).toThrow();
  });

  it('converts integer minor units accurately across currencies and 0-decimal JPY', () => {
    const rates: ExchangeRate[] = [
      {id: 'fx1', baseCurrency: 'USD', quoteCurrency: 'INR', rateMicros: 85_000_000, updatedAtUtc: 1000, source: 'manual'},
      {id: 'fx2', baseCurrency: 'JPY', quoteCurrency: 'INR', rateMicros: 600_000, updatedAtUtc: 1000, source: 'manual'},
    ];
    // $10.00 (1000 cents) -> ₹850.00 (85000 paise)
    expect(convertMinorCurrency(1000, 'USD', 'INR', rates)).toBe(85000);
    // ¥1000 (1000 yen, 0 decimals) -> ₹600.00 (60000 paise)
    expect(convertMinorCurrency(1000, 'JPY', 'INR', rates)).toBe(60000);
  });

  it('supports schema v3 migrations, soft-delete restore, and strips secrets on export', async () => {
    const db = await ThadamDb.createInMemoryForTest();
    expect(db.getSchemaVersion()).toBe(3);

    const profileId = db.getSettings().activeProfileId;
    db.upsertAccount({
      id: 'acc_fx',
      profileId,
      name: 'USD Wise',
      kind: 'bank',
      openingBalancePaise: 10000,
      currency: 'USD',
      archived: false,
      createdAtUtc: 1000,
    });
    db.upsertTransaction({
      id: 'tx_del',
      profileId,
      type: 'expense',
      amountPaise: 25000,
      accountId: 'acc_fx',
      toAccountId: null,
      categoryId: null,
      occurredUtc: 5000,
      note: 'Test trash restore',
      tags: ['test'],
      templateId: null,
      createdAtUtc: 5000,
    });

    db.deleteTransaction('tx_del');
    expect(db.getTransactions(profileId).length).toBe(0);
    expect(db.getDeletedTransactions(profileId).length).toBe(1);

    db.restoreTransaction('tx_del');
    expect(db.getTransactions(profileId).length).toBe(1);

    db.upsertExchangeRate({
      id: 'fx_usd_inr',
      baseCurrency: 'USD',
      quoteCurrency: 'INR',
      rateMicros: 86_000_000,
      updatedAtUtc: 1000,
      source: 'manual',
    });
    db.upsertAutomation({
      id: 'auto_1',
      profileId,
      name: 'Tag Swiggy',
      triggerType: 'tx_note_match',
      triggerMatch: 'swiggy',
      actionType: 'add_tag',
      actionValue: 'food',
      enabled: true,
      createdAtUtc: 1000,
    });

    db.updateSettings({aiEnabled: true, aiApiKey: 'sk-secret-key', pinHash: 'hash', pinSalt: 'salt'});

    const bundle = db.exportBundle();
    expect((bundle.settings as Record<string, unknown>).aiApiKey).toBeUndefined();
    expect((bundle.settings as Record<string, unknown>).pinHash).toBeUndefined();
    expect(bundle.exchangeRates?.length).toBe(1);
    expect(bundle.automations?.length).toBe(1);
  });
});

describe('India-First Importers & Statistical Insights', () => {
  it('parses Indian Bank DD/MM/YYYY CSV, UPI CSV, OFX, QIF, MT940, Beancount and flags duplicates', () => {
    const categories: Category[] = [
      {id: 'cat_food', profileId: 'p1', parentId: null, kind: 'expense', name: 'Eating Out', color: '#15803D', sortOrder: 1},
    ];
    const existing: Transaction[] = [
      {
        id: 'ex1',
        profileId: 'p1',
        type: 'expense',
        amountPaise: 32000,
        accountId: 'acc1',
        toAccountId: null,
        categoryId: 'cat_food',
        occurredUtc: Date.UTC(2026, 4, 10, 12, 0),
        note: 'Swiggy Dinner',
        tags: [],
        templateId: null,
        createdAtUtc: 1000,
      },
    ];

    const hdfcCsv = [
      'Date,Narration,Withdrawal Amt.,Deposit Amt.',
      '10/05/2026,UPI/Swiggy Dinner,320.00,',
      '11/05/2026,NEFT Salary Credit,,85000.00',
    ].join('\n');

    const bankParsed = parseStatementText(hdfcCsv, {categories, existingTransactions: existing});
    expect(bankParsed.length).toBe(2);
    expect(bankParsed[0].detectedFormat).toBe('indian_bank_csv');
    expect(bankParsed[0].amountPaise).toBe(32000);
    expect(bankParsed[0].isDuplicate).toBe(true);
    expect(bankParsed[0].suggestedCategoryId).toBe('cat_food');
    expect(bankParsed[1].type).toBe('income');
    expect(bankParsed[1].amountPaise).toBe(8500000);

    const upiCsv = 'Date,UTR,Merchant,Amount,Type\n12/05/2026,4132009988,Zomato Chai,140.50,DEBIT';
    const upiParsed = parseStatementText(upiCsv, {categories});
    expect(upiParsed[0].detectedFormat).toBe('upi_india');
    expect(upiParsed[0].amountPaise).toBe(14050);

    const ofxText = '<OFX><STMTTRN><TRNAMT>-450.00<DTPOSTED>20260512<NAME>BigBasket</STMTTRN></OFX>';
    expect(parseStatementText(ofxText)[0]).toMatchObject({detectedFormat: 'ofx', type: 'expense', amountPaise: 45000});

    const qifText = '!Type:Bank\nD12/05/2026\nT-250.00\nPNamma Metro\n^';
    expect(parseStatementText(qifText)[0]).toMatchObject({detectedFormat: 'qif', type: 'expense', amountPaise: 25000});

    const mt940Text = ':20:STMT\n:61:260512D199,50\n:86:Jio Fiber';
    expect(parseStatementText(mt940Text)[0]).toMatchObject({detectedFormat: 'mt940', type: 'expense', amountPaise: 19950});

    const beancountText = '2026-05-12 * "Dmart" "Weekly groceries"\n  Expenses:Groceries  1200.00 INR\n  Assets:Bank';
    expect(parseStatementText(beancountText)[0]).toMatchObject({detectedFormat: 'beancount', type: 'expense', amountPaise: 120000});

    expect(suggestCategoryFromNote('swiggy order', 'expense', categories, [])).toBe('cat_food');
  });

  it('computes Indian FY bounds, AND/OR query filtering, and distribution statistics', () => {
    const fy = getIndianFiscalYearBoundsUtc(Date.UTC(2026, 4, 15)); // May 2026 -> FY 2026-27
    expect(fy.label).toBe('FY 2026-27');

    const categories: Category[] = [
      {id: 'c1', profileId: 'p1', parentId: null, kind: 'expense', name: 'Groceries', color: '#15803D', sortOrder: 1},
      {id: 'c2', profileId: 'p1', parentId: null, kind: 'expense', name: 'Travel', color: '#1D4ED8', sortOrder: 2},
    ];
    const txs: Transaction[] = [
      {
        id: 't1', profileId: 'p1', type: 'expense', amountPaise: 10000, accountId: 'a1', toAccountId: null,
        categoryId: 'c1', occurredUtc: Date.UTC(2026, 4, 2), note: 'Milk', tags: ['daily'], templateId: null, createdAtUtc: 1,
      },
      {
        id: 't2', profileId: 'p1', type: 'expense', amountPaise: 20000, accountId: 'a1', toAccountId: null,
        categoryId: 'c1', occurredUtc: Date.UTC(2026, 4, 3), note: 'Vegetables', tags: ['daily'], templateId: null, createdAtUtc: 2,
      },
      {
        id: 't3', profileId: 'p1', type: 'expense', amountPaise: 30000, accountId: 'a1', toAccountId: null,
        categoryId: 'c2', occurredUtc: Date.UTC(2026, 4, 4), note: 'Metro pass', tags: ['commute'], templateId: null, createdAtUtc: 3,
      },
      {
        id: 't4', profileId: 'p1', type: 'expense', amountPaise: 100000, accountId: 'a1', toAccountId: null,
        categoryId: 'c2', occurredUtc: Date.UTC(2026, 4, 5), note: 'Train ticket', tags: ['trip'], templateId: null, createdAtUtc: 4,
      },
    ];

    const filteredAnd = filterTransactionsByInsightsQuery(
      txs,
      {
        combinator: 'AND',
        dateRange: 'fy_india',
        rules: [
          {id: 'r1', field: 'categoryId', value: 'c2'},
          {id: 'r2', field: 'minPaise', value: '500'},
        ],
      },
      categories,
      Date.UTC(2026, 4, 15)
    );
    expect(filteredAnd.map((t) => t.id)).toEqual(['t4']);

    const stats = computeTransactionStatistics(txs, categories, 'INR');
    expect(stats.count).toBe(4);
    expect(stats.sumMinor).toBe(160000);
    expect(stats.medianMinor).toBe(25000);
    expect(stats.p95Minor).toBeGreaterThanOrEqual(89500);
    expect(stats.gini).toBeGreaterThan(0);
    expect(stats.hhi).toBeGreaterThan(5000);
    expect(stats.pareto80Count).toBe(1);
  });
});

