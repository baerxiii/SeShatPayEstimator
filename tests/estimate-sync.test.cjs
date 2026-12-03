const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

function app(initial = {}, rows = new Map()) {
    const storage = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
    const localStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value)
    };
    const user = { id: 'user-a', email: 'a@example.com' };
    let activeUser = user;
    let failure = null;
    let lostResponse = false;
    let historyError = null;
    let confirmation = true;
    const alerts = [];
    const client = {
        auth: { getUser: async () => ({ data: { user: activeUser }, error: null }) },
        from(table) {
            return {
                upsert(values) {
                    return { select: () => ({ single: async () => {
                        if (failure) return { error: { message: failure } };
                        const row = values[0];
                        const key = `${row.user_id}:${row.client_id}`;
                        const saved = { ...row, id: rows.get(key)?.id || rows.size + 1 };
                        rows.set(key, saved);
                        if (lostResponse) return { error: { message: 'connection lost' } };
                        return { data: saved, error: null };
                    } }) };
                },
                select() {
                    return { eq: (field, id) => ({ order: async () => table === 'pay_history'
                        ? { data: historyError ? null : [...rows.values()].filter(row => row.user_id === id), error: historyError }
                        : { data: [], error: null } }) };
                },
                delete() {
                    return { eq: (field, id) => ({ eq: (ownerField, ownerId) => ({
                        select: () => ({ single: async () => {
                            if (failure) return { error: { message: failure } };
                            const entry = [...rows.entries()].find(([, row]) => row.id === id && row.user_id === ownerId);
                            if (!entry) return { data: null, error: null };
                            rows.delete(entry[0]);
                            return { data: entry[1], error: null };
                        } })
                    }) }) };
                }
            };
        }
    };
    const html = fs.readFileSync('index.html', 'utf8');
    const script = html.slice(html.indexOf('    (function () {'), html.indexOf('        function bindEvent('));
    const context = {
        localStorage, crypto: { randomUUID }, console,
        document: { getElementById: () => null },
        alert: message => alerts.push(message),
        confirm: () => confirmation,
        setTimeout
    };
    vm.runInNewContext(script + `
        supabaseClient = testClient;
        currentUser = testUser;
        ensureSupabaseLoaded = async () => true;
        calculatePayroll = () => ({ gross: 100, netFromHours: 75, mileage: 10, netTotal: 85 });
        renderHistory = () => {};
        updateTaxLearning = () => {};
        updateAccountStatus = text => { lastStatus = text; };
        let lastStatus = '';
        globalThis.api = {
            savePayPeriod, syncNowHandler, loadUserData, deleteRecord, useLocalMode,
            history: () => payHistory, pending: readPendingEstimates,
            status: () => lastStatus,
            setUser: user => { currentUser = user; },
            setStubs: stubs => { paystubs = stubs; }
        };
    })();`, Object.assign(context, { testClient: client, testUser: user }));
    return {
        ...context.api, rows, alerts, storage,
        fail: value => { failure = value; },
        loseResponse: value => { lostResponse = value; },
        failHistory: value => { historyError = value ? { message: value } : null; },
        confirm: value => { confirmation = value; },
        switchUser: next => { activeUser = next; context.api.setUser(next); }
    };
}

test('saves using actual schema and loads on another device', async () => {
    const a = app();
    await a.savePayPeriod();
    assert.equal(a.pending().length, 0);
    const row = [...a.rows.values()][0];
    assert.equal(row.gross_pay, 100);
    assert.equal(row.net_pay, 85);
    assert.ok(row.client_id);
    const b = app({}, a.rows);
    await b.loadUserData(false);
    assert.equal(b.history()[0].net, 85);
    assert.equal(b.history()[0].date, row.pay_date);
});

test('retries an uncertain upload without creating a duplicate', async () => {
    const a = app();
    a.loseResponse(true);
    await a.savePayPeriod();
    assert.equal(a.pending().length, 1);
    assert.equal(a.rows.size, 1);
    a.loseResponse(false);
    await a.syncNowHandler();
    assert.equal(a.pending().length, 0);
    assert.equal(a.rows.size, 1);
});

test('preserves local estimates when cloud loading fails and isolates account-owned pending records', async () => {
    const a = app();
    a.fail('offline');
    await a.savePayPeriod();
    a.failHistory('unavailable');
    await a.loadUserData(false);
    assert.equal(a.pending().length, 1);
    assert.match(a.status(), /unavailable/);
    a.switchUser({ id: 'user-b', email: 'b@example.com' });
    a.failHistory(null);
    await a.loadUserData(false);
    assert.equal(a.history().length, 0);
    assert.equal(a.pending().length, 1);
});

test('requires confirmation before assigning legacy local estimates', async () => {
    const record = { date: '2024-01-01', gross: 100, net: 80, mileage: 10 };
    const a = app({ payHistory: [record, record] });
    a.confirm(false);
    await a.syncNowHandler();
    assert.equal(a.pending().length, 2);
    assert.equal(a.rows.size, 0);
    a.confirm(true);
    await a.syncNowHandler();
    assert.equal(a.pending().length, 0);
    assert.equal(a.rows.size, 2);
    assert.equal([...a.rows.values()][0].net_pay, 80);
});

test('keeps a cloud estimate visible when deletion fails', async () => {
    const a = app();
    await a.savePayPeriod();
    a.fail('delete failed');
    await a.deleteRecord(0);
    assert.equal(a.history().length, 1);
    assert.equal(a.rows.size, 1);
    assert.match(a.alerts.at(-1), /delete failed/);
});
