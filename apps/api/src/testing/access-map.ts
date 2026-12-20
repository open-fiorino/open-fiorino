/**
 * The access every route and MCP tool is meant to have. `access-map.spec.ts` compares it with the app and fails on
 * a route or tool that is missing here; `e2e/access-map.spec.ts` sends each one without login, as a viewer and
 * with ids of another household. Described in `docs/access-tests.md`.
 */

/** How a caller proves who they are: nothing, the session cookie, or an MCP token (Bearer). */
export type Login = 'public' | 'session' | 'token';

/**
 * Which roles pass the route guard. `default`: everyone reads (GET), the administrator changes; `importers`: uploads,
 * downloads and settings of the person, also for the importer; `everyone`: a personal route every role may use;
 * `owner`: only the administrator, also to read; `adults`: not a child.
 */
export type RoleRule = 'default' | 'importers' | 'everyone' | 'owner' | 'adults';

/**
 * What the route reaches. `none`: no stored data; `self`: rows of the signed-in person;
 * `household`: rows of the household; `accounts`: accounts, by the level `Access` gives;
 * `app`: shared by the whole server (public feedback, the catalogue of instruments).
 */
export type Data = 'none' | 'self' | 'household' | 'accounts' | 'app';

/** Tables whose ids appear in paths and tool arguments. */
export type Table =
  | 'api_tokens'
  | 'bank_accounts'
  | 'bank_tx'
  | 'bills'
  | 'broker_accounts'
  | 'broker_ops'
  | 'businesses'
  | 'categories'
  | 'category_rules'
  | 'chat_threads'
  | 'envelopes'
  | 'feedback'
  | 'imports'
  | 'invites'
  | 'jars'
  | 'leases'
  | 'loan_events'
  | 'loans'
  | 'pdf_passwords'
  | 'reminders'
  | 'sessions'
  | 'users';

export interface RouteAccess {
  login: Login;
  roles: RoleRule;
  data: Data;
  /** Table of each id in the path; the e2e test puts ids of another household there. */
  ids?: Partial<Record<string, Table>>;
  /** A path value that is not a row id, e.g. a year or a feature name. */
  values?: Record<string, string>;
  /** A valid query and body, so a refusal comes from the access check and not from the schema. */
  query?: string;
  body?: unknown;
}

const at = (data: Data, more: Partial<RouteAccess> = {}): RouteAccess => ({
  login: 'session',
  roles: 'default',
  data,
  ...more,
});
const personal = (more: Partial<RouteAccess> = {}) => at('self', { roles: 'everyone', ...more });
const imports = (data: Data, more: Partial<RouteAccess> = {}) => at(data, { roles: 'importers', ...more });
const open = (): RouteAccess => ({ login: 'public', roles: 'default', data: 'none' });

const YEAR = { year: '2026' };
const MONTH = 'month=2026-12';
const LOAN = { name: 'Dom', amount: 1000, firstDue: '2024-01-15', months: 12, rate: 5, kind: 'equal' };
const FIRM = { name: 'JDG', accountId: null, tax: 'linear', zus: 'full', vat: 'monthly' };
const LEASE = { name: 'Auto', lessor: 'Leasing', firstDue: '2025-06-15', months: 36, installment: 1000 };

export const ROUTES: Record<string, RouteAccess> = {
  'GET /api/health': open(),
  'GET /api/auth/signup': open(),
  'POST /api/auth/register': open(),
  'GET /api/auth/invite/:token': { ...open(), values: { token: 'x' } },
  'POST /api/auth/join': open(),
  'POST /api/auth/login': open(),
  'POST /api/auth/logout': open(),
  'GET /api/auth/me': at('self'),
  'PATCH /api/auth/me': personal(),
  'POST /api/auth/password': personal(),
  'POST /api/auth/delete': personal(),
  'POST /api/auth/email': personal(),
  'POST /api/auth/two-factor/setup': personal(),
  'POST /api/auth/two-factor/enable': personal(),
  'POST /api/auth/two-factor/disable': personal(),
  'GET /api/auth/sessions': at('self'),
  'DELETE /api/auth/sessions/:id': personal({ ids: { id: 'sessions' } }),
  'POST /api/auth/sessions/logout-all': personal(),
  'GET /api/auth/tokens': at('self'),
  'POST /api/auth/tokens': personal(),
  'DELETE /api/auth/tokens/:id': personal({ ids: { id: 'api_tokens' } }),

  'GET /api/imports': at('accounts'),
  'GET /api/imports/sources': at('none'),
  'POST /api/imports/recognise': imports('none'),
  'POST /api/imports/broker': imports('accounts'),
  'DELETE /api/imports/:id': imports('accounts', { ids: { id: 'imports' } }),

  'GET /api/investments/mix': at('accounts'),
  'PUT /api/investments/plan': at('household'),
  'DELETE /api/investments/plan': at('household'),
  'PUT /api/investments/benchmark': at('household'),
  'PUT /api/investments/instruments/:id/note': at('household', { values: { id: '1' } }),
  'GET /api/investments/income': at('accounts'),
  'GET /api/investments/income/year': at('accounts'),
  'GET /api/investments/costs': at('accounts'),
  'GET /api/investments/portfolio': at('accounts'),
  'GET /api/investments/sales': at('accounts'),
  'GET /api/investments/series': at('accounts'),
  'GET /api/investments/operations': at('accounts'),
  'GET /api/investments/operations/:id': at('accounts', { ids: { id: 'broker_ops' } }),
  'GET /api/investments/instruments/:id': at('accounts', { values: { id: '1' } }),
  'POST /api/investments/operations': at('accounts'),
  'DELETE /api/investments/operations/:id': at('accounts', { ids: { id: 'broker_ops' } }),
  'GET /api/investments/brokers': at('none'),
  'GET /api/investments/search': at('app'),
  'POST /api/investments/accounts': at('accounts'),
  'GET /api/investments/accounts/:id/removal': at('accounts', { ids: { id: 'broker_accounts' } }),
  'DELETE /api/investments/accounts/:id': at('accounts', { ids: { id: 'broker_accounts' } }),
  'POST /api/investments/accounts/:id/restore': at('accounts', { ids: { id: 'broker_accounts' } }),
  'PATCH /api/investments/accounts/:id': at('accounts', {
    ids: { id: 'broker_accounts' },
    body: { name: 'Konto' },
  }),
  'PATCH /api/investments/instruments/:id': at('household', { values: { id: '1' } }),

  'POST /api/mcp': { login: 'token', roles: 'everyone', data: 'accounts' },
  'GET /api/mcp': { login: 'token', roles: 'everyone', data: 'none' },
  'DELETE /api/mcp': { login: 'token', roles: 'everyone', data: 'none' },

  'GET /api/bank/transactions': at('accounts'),
  'GET /api/bank/transactions/totals': at('accounts'),
  'GET /api/bank/months': at('accounts'),
  'GET /api/bank/transactions/proposals': at('accounts'),
  'POST /api/bank/transactions/bulk': at('accounts'),
  'POST /api/bank/transactions/assign': at('accounts'),
  'GET /api/bank/tags': at('accounts'),
  'POST /api/bank/transactions': at('accounts'),
  'PATCH /api/bank/transactions/:id': at('accounts', { ids: { id: 'bank_tx' }, body: { categoryId: null } }),
  'DELETE /api/bank/transactions/:id': at('accounts', { ids: { id: 'bank_tx' } }),
  'GET /api/bank/accounts': at('accounts'),
  'POST /api/bank/accounts': at('accounts'),
  'GET /api/bank/accounts/:id/removal': at('accounts', { ids: { id: 'bank_accounts' } }),
  'DELETE /api/bank/accounts/:id': at('accounts', { ids: { id: 'bank_accounts' } }),
  'POST /api/bank/accounts/:id/restore': at('accounts', { ids: { id: 'bank_accounts' } }),
  'PATCH /api/bank/accounts/:id': at('accounts', { ids: { id: 'bank_accounts' }, body: { name: 'Konto' } }),
  'GET /api/bank/categories': at('household'),
  'POST /api/bank/categories': at('household'),
  'GET /api/bank/rules': at('household'),
  'DELETE /api/bank/rules/:id': at('household', { ids: { id: 'category_rules' } }),
  'POST /api/bank/preview': imports('accounts'),
  'POST /api/bank/import': imports('accounts'),
  'PUT /api/bank/transactions/:id/privacy': imports('accounts', {
    ids: { id: 'bank_tx' },
    body: { hiddenFrom: [], until: null },
  }),
  'GET /api/bank/hidden': at('self'),
  'GET /api/bank/personal': at('self', { query: MONTH }),
  'GET /api/bank/hide-rule': at('self'),
  'PUT /api/bank/hide-rule': imports('self'),

  'GET /api/envelopes': at('household', { query: MONTH }),
  'GET /api/envelopes/proposal': at('household', { query: MONTH }),
  'POST /api/envelopes': at('household'),
  'POST /api/envelopes/start': at('household'),
  'POST /api/envelopes/move': at('household'),
  'POST /api/envelopes/copy': at('household'),
  'POST /api/envelopes/cover': at('household'),
  'POST /api/envelopes/uncover': at('household'),
  'POST /api/envelopes/distribute': at('household'),
  'POST /api/envelopes/next': at('household'),
  'POST /api/envelopes/next/undo': at('household'),
  'PATCH /api/envelopes/:id': at('household', { ids: { id: 'envelopes' }, body: { name: 'Koperta' } }),
  'DELETE /api/envelopes/:id': at('household', { ids: { id: 'envelopes' } }),

  'GET /api/loans': at('accounts'),
  'POST /api/loans': at('accounts'),
  'GET /api/loans/preview': at('none', {
    query: 'amount=1000&firstDue=2024-01-15&months=12&rate=5&kind=equal&name=x',
  }),
  'POST /api/loans/history': imports('none'),
  'GET /api/loans/:id/preview': at('accounts', {
    ids: { id: 'loans' },
    query: 'amount=1000&firstDue=2024-01-15&months=12&rate=5&kind=equal&name=x',
  }),
  'GET /api/loans/:id': at('accounts', { ids: { id: 'loans' } }),
  'PUT /api/loans/:id': at('accounts', { ids: { id: 'loans' }, body: LOAN }),
  'DELETE /api/loans/:id': at('accounts', { ids: { id: 'loans' } }),
  'GET /api/loans/:id/removal': at('accounts', { ids: { id: 'loans' } }),
  'POST /api/loans/:id/restore': at('accounts', { ids: { id: 'loans' } }),
  'PUT /api/loans/:id/history': imports('accounts', { ids: { id: 'loans' }, body: { installments: [] } }),
  'POST /api/loans/:id/events': at('accounts', {
    ids: { id: 'loans' },
    body: { type: 'rate', date: '2024-06-01', rate: 6 },
  }),
  'DELETE /api/loans/:id/events/:eventId': at('accounts', { ids: { id: 'loans', eventId: 'loan_events' } }),
  'GET /api/loans/:id/simulate': at('accounts', { ids: { id: 'loans' }, query: 'amount=100' }),
  'GET /api/loans/:id/annex': at('accounts', { ids: { id: 'loans' }, query: 'cost=100&rate=5&months=60' }),
  'GET /api/loans/saving-rates': at('accounts'),
  'GET /api/loans/payoff': at('accounts'),
  'GET /api/loans/choices': at('accounts'),
  'GET /api/loans/payment/:txId': at('accounts', { ids: { txId: 'bank_tx' } }),
  'POST /api/loans/:id/payments': at('accounts', { ids: { id: 'loans' }, body: { txId: 1 } }),
  'DELETE /api/loans/:id/payments/:txId': at('accounts', { ids: { id: 'loans', txId: 'bank_tx' } }),

  'GET /api/reports/:year': at('accounts', { values: YEAR }),
  'GET /api/reports/:year/csv': imports('accounts', { values: YEAR, query: 'tab=rok' }),

  'GET /api/savings': at('household'),
  'PUT /api/savings': at('household'),
  'GET /api/savings/split': at('household', { query: MONTH }),
  'PUT /api/savings/categories/:id': at('household', { ids: { id: 'categories' }, body: { kind: 'need' } }),
  'POST /api/savings/pay-first': at('household'),
  'POST /api/savings/week52': at('household'),
  'GET /api/savings/jars': at('household'),
  'POST /api/savings/jars': at('household'),
  'PATCH /api/savings/jars/:id': at('household', { ids: { id: 'jars' }, body: { name: 'Słoik' } }),
  'DELETE /api/savings/jars/:id': at('household', { ids: { id: 'jars' } }),
  'POST /api/savings/jars/:id/deposits': at('household', {
    ids: { id: 'jars' },
    body: { amount: 10, date: '2026-12-01' },
  }),

  'GET /api/account/export': imports('self'),
  'GET /api/dashboard': at('accounts'),

  'GET /api/tax/years': at('self'),
  'GET /api/tax/pit38/:year': at('self', { values: YEAR }),
  'GET /api/tax/pit38/:year/csv': imports('self', { values: YEAR }),
  'PUT /api/tax/pit38/:year/pit8c': imports('self', { values: YEAR }),
  'PUT /api/tax/losses/:year': imports('self', { values: { year: '2024' } }),
  'DELETE /api/tax/losses/:year': imports('self', { values: { year: '2024' } }),
  'GET /api/tax/relief/:year': at('accounts', { values: YEAR }),
  'PUT /api/tax/relief/:year/settings': imports('household', { values: YEAR }),
  'PUT /api/tax/relief/:year/accounts/:id': at('accounts', {
    values: YEAR,
    ids: { id: 'broker_accounts' },
    body: { amount: 1 },
  }),

  'GET /api/feedback': at('app'),
  'GET /api/feedback/summary': at('app'),
  'GET /api/feedback/similar': at('app', { query: 'title=kredyt' }),
  'POST /api/feedback': personal({ data: 'app' }),
  'PUT /api/feedback/:id/vote': personal({ data: 'app', ids: { id: 'feedback' } }),
  'DELETE /api/feedback/:id/vote': personal({ data: 'app', ids: { id: 'feedback' } }),
  'PATCH /api/feedback/:id': personal({ data: 'app', ids: { id: 'feedback' }, body: { reply: 'x' } }),

  'GET /api/chat': personal(),
  'POST /api/chat/consent': personal(),
  'DELETE /api/chat/consent': personal(),
  'GET /api/chat/threads': personal(),
  'GET /api/chat/threads/:id': personal({ ids: { id: 'chat_threads' } }),
  'DELETE /api/chat/threads/:id': personal({ ids: { id: 'chat_threads' } }),
  'POST /api/chat/ask': personal({ data: 'accounts' }),

  'GET /api/bills': at('household'),
  'GET /api/budget': at('accounts'),
  'POST /api/bills': at('household'),
  'DELETE /api/bills/:id': at('household', { ids: { id: 'bills' } }),

  'GET /api/mail': at('self'),
  'POST /api/mail/test': imports('self'),
  'PUT /api/mail/mailbox': imports('self'),
  'DELETE /api/mail/mailbox': imports('self'),
  'POST /api/mail/check': imports('self'),
  'GET /api/mail/messages': at('self'),
  'GET /api/mail/passwords': at('self'),
  'POST /api/mail/passwords': imports('self'),
  'PATCH /api/mail/passwords/:id': imports('self', { ids: { id: 'pdf_passwords' }, body: { label: 'Bank' } }),
  'DELETE /api/mail/passwords/:id': imports('self', { ids: { id: 'pdf_passwords' } }),

  'GET /api/businesses': at('accounts'),
  'POST /api/businesses': at('accounts'),
  'GET /api/businesses/leases': at('accounts'),
  'GET /api/businesses/:id': at('accounts', { ids: { id: 'businesses' } }),
  'PUT /api/businesses/:id': at('accounts', { ids: { id: 'businesses' }, body: FIRM }),
  'DELETE /api/businesses/:id': at('accounts', { ids: { id: 'businesses' } }),
  'POST /api/businesses/:id/leases': at('accounts', { ids: { id: 'businesses' }, body: LEASE }),
  'DELETE /api/businesses/:id/leases/:leaseId': at('accounts', {
    ids: { id: 'businesses', leaseId: 'leases' },
  }),

  'GET /api/layout': at('self'),
  'PATCH /api/layout/features': personal(),
  'POST /api/layout/features/:id/later': personal({ values: { id: 'saving' } }),
  'PUT /api/layout/dashboard': personal(),
  'DELETE /api/layout/dashboard': personal(),

  'GET /api/household': at('household'),
  'POST /api/household/invites': at('household'),
  'DELETE /api/household/invites/:id': at('household', { ids: { id: 'invites' } }),
  'PATCH /api/household/members/:id': at('household', {
    ids: { id: 'users' },
    body: { role: 'viewer' },
  }),
  'POST /api/household/members/:id/revoke': at('household', { ids: { id: 'users' } }),
  'POST /api/household/members/:id/restore': at('household', { ids: { id: 'users' } }),
  'GET /api/household/members/:id/preview': at('household', { roles: 'owner', ids: { id: 'users' } }),
  'GET /api/household/visibility': at('household', { roles: 'adults' }),
  'PUT /api/household/visibility': imports('household'),
  'PUT /api/household/default': personal(),
  'PUT /api/household/whose': personal(),

  'GET /api/search': at('accounts', { query: 'q=ab' }),

  'GET /api/reminders': at('self'),
  'POST /api/reminders': personal(),
  'DELETE /api/reminders/:id': personal({ ids: { id: 'reminders' } }),
  'POST /api/reminders/snooze': personal(),
  'POST /api/reminders/close': personal(),
  'POST /api/reminders/seen': personal(),
  'PUT /api/reminders/kinds': personal(),
};

export interface ToolAccess {
  /** Changes data: only for a write token of a role that may write. */
  writes: boolean;
  data: Data;
  ids?: Partial<Record<string, Table>>;
  /** Valid arguments, so a refusal comes from the access check. */
  args?: Record<string, unknown>;
}

const reads = (data: Data, more: Partial<ToolAccess> = {}): ToolAccess => ({ writes: false, data, ...more });
const writes = (data: Data, more: Partial<ToolAccess> = {}): ToolAccess => ({ writes: true, data, ...more });

export const TOOLS: Record<string, ToolAccess> = {
  list_accounts: reads('accounts'),
  get_portfolio: reads('accounts', { ids: { accountId: 'broker_accounts' } }),
  list_transactions: reads('accounts'),
  list_bank_accounts: reads('accounts'),
  search_bank_transactions: reads('accounts'),
  sum_by_month: reads('accounts'),
  get_envelopes: reads('household'),
  list_loans: reads('accounts'),
  get_loan: reads('accounts', { ids: { loanId: 'loans' } }),
  simulate_overpayment: reads('accounts', { ids: { loanId: 'loans' }, args: { amount: 100 } }),
  check_annex: reads('accounts', { ids: { loanId: 'loans' }, args: { cost: 100, rate: 5, months: 60 } }),
  get_yearly_report: reads('accounts'),
  list_categories: reads('household'),
  find_instrument: reads('app'),
  create_account: writes('accounts'),
  add_transactions: writes('accounts', {
    ids: { accountId: 'broker_accounts' },
    args: { transactions: [{ type: 'deposit', date: '2024-01-02', amount: 10 }] },
  }),
  delete_transaction: writes('accounts', { ids: { id: 'broker_ops' } }),
  add_cash_transaction: writes('accounts', {
    ids: { accountId: 'bank_accounts', categoryId: 'categories' },
    args: { date: '2024-01-02', amount: -10, description: 'Sklep' },
  }),
  set_transaction_category: writes('accounts', { ids: { id: 'bank_tx', categoryId: 'categories' } }),
  move_envelope_plan: writes('household'),
  add_loan_overpayment: writes('accounts', {
    ids: { loanId: 'loans' },
    args: { date: '2024-06-01', amount: 100, effect: 'lower' },
  }),
  add_loan_rate_change: writes('accounts', {
    ids: { loanId: 'loans' },
    args: { date: '2024-06-01', rate: 6 },
  }),
};
