import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../../testing/xlsx.js';
import { BrokerFormatError, RawFile } from '../adapter.js';
import { detect } from '../index.js';
import { adaptersById } from '../index.js';
import { flexTime } from './ibkr-parser.js';
import { ibkr } from './index.js';

const ROOT = join(import.meta.dirname, '../../../../../..');
const SAMPLES = join(ROOT, 'samples');
const example = (path: string) => new RawFile(path, readFileSync(join(ROOT, 'integrations', path)));
const sample = (name: string) => new RawFile(name, readFileSync(join(SAMPLES, name)));
const XML = sample('ibkr-sample.xml');
const CSV = sample('ibkr-sample.csv');
const text = (s: string, name = 'flex.xml') => new RawFile(name, new TextEncoder().encode(s));

const statement = (body: string, account = 'U0000000') =>
  `<FlexQueryResponse queryName="q" type="AF"><FlexStatements count="1"><FlexStatement accountId="${account}" fromDate="20260101" toDate="20261231">${body}</FlexStatement></FlexStatements></FlexQueryResponse>`;

describe('ibkr', () => {
  it('reads trades, commissions and cash in the base currency', () => {
    const f = ibkr.read(XML);
    expect(f).toMatchObject({ account: 'U0000000', currency: 'PLN', currencyGuessed: false });
    expect(f.ops.map((o) => [o.type, o.symbol, o.quantity, o.price, o.amount])).toEqual([
      ['deposit', null, null, null, 10000],
      ['fee', null, null, null, -8],
      ['buy', 'AAPL.US', 10, 190, -7600],
      ['fee', 'AAPL.US', null, null, -4],
      ['buy', 'BRK.B.US', 2, 450, -3600],
      ['fee', 'BRK.B.US', null, null, -4],
      ['buy', 'VWCE.DE', 5, 120, -2550],
      ['fee', 'VWCE.DE', null, null, -5.31],
      ['interest', null, null, null, 1.23],
      ['dividend', 'AAPL.US', null, null, 10.27],
      ['tax', 'AAPL.US', null, null, -1.54],
      ['fee', null, null, null, -39.5],
      ['sell', 'AAPL.US', 4, 210, 3276],
      ['fee', 'AAPL.US', null, null, -3.9],
      ['withdrawal', null, null, null, -500],
    ]);
    expect(f.ops[2]).toMatchObject({
      time: '2026-01-06T15:35:12',
      name: 'APPLE INC',
      externalId: 'trade:5001',
    });
    expect(f.ops[3].externalId).toBe('trade:5001');
    expect(f.ops[6].name).toBe('VANGUARD FTSE ALL-WORLD & ACC');
  });

  it('names skipped forex trades and the split instead of importing them', () => {
    const { warnings } = ibkr.read(XML);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('przewalutowania (1)');
    expect(warnings[1]).toContain('AAPL.US (2026-03-20)');
  });

  it('gives the same operations from the XML and the CSV of one report', () => {
    expect(ibkr.read(CSV)).toEqual(ibkr.read(XML));
  });

  it('gives the same ids on a second read', () => {
    const ids = (file: RawFile) => ibkr.read(file).ops.map((o) => `${o.externalId}|${o.type}`);
    expect(ids(XML)).toEqual(ids(sample('ibkr-sample.xml')));
    expect(new Set(ids(XML)).size).toBe(15);
  });

  it('converts a USD dividend and its tax on a EUR account', () => {
    const f = ibkr.read(
      text(
        statement(
          `<AccountInformation accountId="U0000000" currency="EUR"/><CashTransactions>` +
            `<CashTransaction accountId="U0000000" currency="USD" fxRateToBase="0.92" symbol="MSFT" isin="US5949181045" dateTime="20260611;202000" amount="7.5" type="Dividends" transactionID="1" levelOfDetail="DETAIL"/>` +
            `<CashTransaction accountId="U0000000" currency="USD" fxRateToBase="0.92" symbol="MSFT" isin="US5949181045" dateTime="20260611;202000" amount="-1.13" type="Withholding Tax" transactionID="2" levelOfDetail="DETAIL"/>` +
            `<CashTransaction accountId="U0000000" currency="USD" fxRateToBase="0.92" symbol="MSFT" dateTime="20260611" amount="6.37" type="Dividends" levelOfDetail="SUMMARY"/>` +
            `</CashTransactions>`,
        ),
      ),
    );
    expect(f.currency).toBe('EUR');
    expect(f.ops.map((o) => [o.type, o.symbol, o.amount, o.externalId])).toEqual([
      ['dividend', 'MSFT.US', 6.9, 'cash:1'],
      ['tax', 'MSFT.US', -1.04, 'cash:2'],
    ]);
  });

  it('guesses the base currency from rows at rate 1 when Account Information is missing', () => {
    const f = ibkr.read(
      text(
        statement(
          `<Trades><Trade accountId="U0000000" currency="EUR" fxRateToBase="1" assetCategory="STK" symbol="SAP" isin="DE0007164600" listingExchange="IBIS" tradeID="9" dateTime="20260105;100000" quantity="1" tradePrice="200" proceeds="-200" ibCommission="0" buySell="BUY" levelOfDetail="EXECUTION"/>` +
            `<Order accountId="U0000000" currency="EUR" fxRateToBase="1" assetCategory="STK" symbol="SAP" dateTime="20260105;100000" quantity="1" tradePrice="200" proceeds="-200" buySell="BUY" levelOfDetail="ORDER"/></Trades>`,
        ),
      ),
    );
    expect(f).toMatchObject({ currency: 'EUR', currencyGuessed: true });
    expect(f.ops.map((o) => [o.type, o.symbol, o.amount])).toEqual([['buy', 'SAP.DE', -200]]);
  });

  it('skips options and other corporate actions with a warning', () => {
    const f = ibkr.read(
      text(
        statement(
          `<Trades><Trade currency="USD" fxRateToBase="1" assetCategory="OPT" symbol="AAPL  260619C00200000" tradeID="1" dateTime="20260105" quantity="1" tradePrice="3" proceeds="-300" ibCommission="-0.7" buySell="BUY"/>` +
            `<Trade currency="USD" fxRateToBase="1" assetCategory="STK" symbol="KO" isin="US1912161007" listingExchange="NYSE" tradeID="2" dateTime="20260105" quantity="3" tradePrice="60" proceeds="-180" ibCommission="-1" buySell="BUY"/></Trades>` +
            `<CorporateActions><CorporateAction currency="USD" symbol="XYZ" description="XYZ(US0000000001) MERGED(Acquisition) FOR USD 10 PER SHARE" type="TC" dateTime="20260301" quantity="-5" proceeds="50" transactionID="3"/>` +
            `<CorporateAction currency="USD" symbol="KO" isin="US1912161007" description="KO(US1912161007) SPLIT 2 FOR 1" type="FS" dateTime="20260401" quantity="3" proceeds="0" transactionID="4"/></CorporateActions>`,
        ),
      ),
    );
    expect(f.ops.map((o) => [o.type, o.symbol, o.amount])).toEqual([
      ['buy', 'KO.US', -180],
      ['fee', 'KO.US', -1],
    ]);
    expect(f.warnings).toEqual([
      expect.stringContaining('OPT (1)'),
      expect.stringContaining('KO.US (2026-04-01)'),
      expect.stringContaining('zdarzenia korporacyjne: 1'),
    ]);
  });

  it('reads the CSV with HEADER and DATA line descriptors', () => {
    const csv = [
      '"HEADER","CTRN","ClientAccountID","CurrencyPrimary","FXRateToBase","Symbol","Date/Time","Amount","Type","TransactionID"',
      '"DATA","CTRN","U0000000","PLN","1","","20260105","500","Deposits/Withdrawals","11"',
    ].join('\n');
    const f = ibkr.read(text(csv, 'flex.csv'));
    expect(f.ops.map((o) => [o.type, o.amount, o.time])).toEqual([['deposit', 500, '2026-01-05T00:00:00']]);
  });

  it('reads the date formats a Flex Query offers', () => {
    expect(flexTime('20260106')).toBe('2026-01-06T00:00:00');
    expect(flexTime('20260106;153512')).toBe('2026-01-06T15:35:12');
    expect(flexTime('2026-01-06')).toBe('2026-01-06T00:00:00');
    expect(flexTime('2026-01-06, 15:35:12')).toBe('2026-01-06T15:35:12');
    expect(flexTime('2026-01-06 15:35')).toBe('2026-01-06T15:35:00');
    expect(flexTime('01/06/2026')).toBeNull();
    expect(flexTime('20261306')).toBeNull();
  });

  it('asks for one query per account', () => {
    const two = `<FlexQueryResponse><FlexStatements count="2"><FlexStatement accountId="U0000001"></FlexStatement><FlexStatement accountId="U0000002"></FlexStatement></FlexStatements></FlexQueryResponse>`;
    expect(() => ibkr.read(text(two))).toThrow(/osobny Flex Query/);
  });

  it('says what to do with an error response or a query without the needed sections', () => {
    const failed =
      '<FlexStatementResponse timestamp="x"><Status>Fail</Status><ErrorCode>1019</ErrorCode><ErrorMessage>Statement generation in progress.</ErrorMessage></FlexStatementResponse>';
    expect(() => ibkr.read(text(failed))).toThrow(/Statement generation in progress/);
    expect(() => ibkr.read(text(statement('<OpenPositions/>')))).toThrow(BrokerFormatError);
    expect(() => ibkr.read(text(statement('<Trades/>')))).toThrow(/nie zawiera żadnych operacji/);
  });

  it('reads a crafted error response and symbol in linear time', () => {
    const start = performance.now();
    expect(() => ibkr.read(text('<FlexStatementResponse><ErrorMessage>'.repeat(1500)))).toThrow(
      BrokerFormatError,
    );
    const trade = (symbol: string, id: number) =>
      `<Trade currency="EUR" fxRateToBase="1" assetCategory="STK" symbol="${symbol}" listingExchange="IBIS" tradeID="${id}" dateTime="20260105" quantity="1" tradePrice="2" proceeds="-2" ibCommission="0" buySell="BUY"/>`;
    const f = ibkr.read(
      text(statement(`<Trades>${trade(`A${'.'.repeat(60_000)}X`, 1)}${trade('sap..', 2)}</Trades>`)),
    );
    expect(performance.now() - start).toBeLessThan(200);
    expect(f.ops.map((o) => o.symbol)).toEqual([`A${'.'.repeat(60_000)}X.DE`, 'SAP.DE']);
  });

  it('scores its own files and nothing else', () => {
    const xlsx = writeXlsx({
      'Cash Operations': [
        ['Type', 'Instrument', 'Ticker', 'Time', 'Amount', 'ID', 'Comment'],
        [
          'Stock purchase',
          'Orlen',
          'PKN.PL',
          serial('2026-01-05T10:00:00'),
          -625,
          '1',
          'OPEN BUY 10 @ 62.50',
        ],
      ],
    });
    const bank = text(
      '#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;#Saldo po operacji;\n',
      'b.csv',
    );
    expect(ibkr.detect(XML)).toBe(1);
    expect(ibkr.detect(CSV)).toBe(0.95);
    expect(ibkr.detect(example('bossa/examples/financial-columns.csv'))).toBe(0);
    expect(ibkr.detect(example('xtb/examples/cash.xlsx'))).toBe(0);
    expect(ibkr.detect(new RawFile('xtb.xlsx', xlsx))).toBe(0);
    expect(ibkr.detect(bank)).toBe(0);
    expect(ibkr.detect(new RawFile('x.pdf', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xff])))).toBe(0);
    for (const own of [XML, CSV]) {
      for (const other of [...adaptersById('xtb'), ...adaptersById('bossa')])
        expect(other.detect(own)).toBe(0);
      expect(detect(own).map((d) => d.adapter.id)).toEqual(['ibkr']);
    }
  });

  const flex = (body: string) => ibkr.read(text(statement(body)));
  const pln = '<AccountInformation accountId="U0000000" currency="PLN"/>';

  it('takes the rate of the day, then the latest rate, then the base currency', () => {
    const f = flex(
      pln +
        '<CashTransactions><CashTransaction currency="USD" fxRateToBase="4" reportDate="20260105" amount="100" type="Deposits/Withdrawals" transactionID="c1"/>' +
        '<CashTransaction currency="USD" fxRateToBase="3.8" settleDate="20260301" amount="-10" type="Other Fees" transactionID="c2"/></CashTransactions>' +
        '<Trades><Trade currency="USD" assetCategory="STK" symbol="AAA" tradeDate="20260105" quantity="2" tradePrice="10" proceeds="-20" ibCommission="-1" ibCommissionCurrency="CHF" tradeID="t1"/>' +
        '<Trade currency="USD" assetCategory="STK" symbol="BBB" isin="US0000000002" dateTime="20260210;153000" quantity="-1" tradePrice="30" proceeds="30" taxes="-0.5" transactionID="x2" buySell="SELL"/>' +
        '<Trade assetCategory="STK" symbol="CCC" listingExchange="WSE" dateTime="20260301" quantity="1" tradePrice="5" proceeds="-5"/></Trades>',
    );
    expect(f.ops.map((o) => [o.externalId, o.type, o.rawType, o.symbol, o.time, o.amount])).toEqual([
      ['trade:t1', 'buy', 'BUY', 'AAA.US', '2026-01-05T00:00:00', -80],
      ['trade:t1', 'fee', 'Commission', 'AAA.US', '2026-01-05T00:00:00', -4],
      ['cash:c1', 'deposit', 'Deposits/Withdrawals', null, '2026-01-05T00:00:00', 400],
      ['trade:x2', 'sell', 'SELL', 'BBB.US', '2026-02-10T15:30:00', 114],
      ['trade:x2:taxes', 'fee', 'Taxes', 'BBB.US', '2026-02-10T15:30:00', -1.9],
      ['row:2026-03-01T00:00:00|CCC|1|-5|0', 'buy', 'BUY', 'CCC.PL', '2026-03-01T00:00:00', -5],
      ['cash:c2', 'fee', 'Other Fees', null, '2026-03-01T00:00:00', -38],
    ]);
    expect(f.warnings).toEqual([]);
  });

  it('reports trades and cash rows it cannot read and trades of unknown classes', () => {
    const f = flex(
      pln +
        '<Trades><Trade currency="CHF" fxRateToBase="0" assetCategory="STK" symbol="DDD" dateTime="20260302" quantity="1" proceeds="-5" buySell="BUY" tradeID="t4"/>' +
        '<Trade currency="PLN" symbol="EEE" dateTime="20260303" quantity="1" tradePrice="1" proceeds="-1" ibCommission="-1" tradeID="t5"/>' +
        '<Trade currency="PLN" assetCategory="STK" dateTime="20260304" quantity="0" proceeds="0" description="ZERO"/>' +
        '<Trade currency="PLN" assetCategory="STK" dateTime="20260304" quantity="1" proceeds="x"/>' +
        '<Trade currency="PLN" assetCategory="STK" symbol="FFF" quantity="1" proceeds="-1" levelOfDetail="CLOSED_LOT"/></Trades>' +
        '<CashTransactions><CashTransaction currency="PLN" amount="5" type="Dividends" dateTime="bad"/>' +
        '<CashTransaction currency="PLN" amount="5" dateTime="bad"/>' +
        '<CashTransaction currency="PLN" amount="7" type="Mystery" dateTime="20260305"/>' +
        '<CashTransaction currency="PLN" amount="7" type="Mystery" dateTime="20260305"/></CashTransactions>',
    );
    expect(f.ops.map((o) => [o.type, o.amount, o.externalId])).toEqual([
      ['other', 7, 'row:2026-03-05T00:00:00|Mystery||7||0'],
      ['other', 7, 'row:2026-03-05T00:00:00|Mystery||7||1'],
    ]);
    expect(f.warnings).toEqual([
      expect.stringContaining('wierszy: 4 (np. „BUY DDD”)'),
      expect.stringContaining('liczy akcje, ETF-y i fundusze): ? (1)'),
      expect.stringContaining('Nieznany rodzaj operacji „Mystery” (2)'),
    ]);
  });

  it('names a trade without a side or symbol by its description', () => {
    const f = flex(
      pln +
        '<Trades><Trade currency="PLN" assetCategory="STK" description="NO DATE" quantity="1" proceeds="-1"/>' +
        '<Trade currency="PLN" assetCategory="STK" quantity="1" proceeds="-1"/>' +
        '<Trade currency="PLN" assetCategory="ETF" symbol="ETFX" dateTime="20260105" quantity="1" proceeds="-1"/></Trades>',
    );
    expect(f.ops.map((o) => [o.symbol, o.name, o.comment])).toEqual([['ETFX.PL', null, '']]);
    expect(f.warnings[0]).toContain('wierszy: 2 (np. „NO DATE”)');
  });

  it('reads cash dates from any date field and keeps names only for cash with a symbol', () => {
    const cash = (attrs: string, id: string) =>
      `<CashTransaction currency="PLN" amount="1" type="Broker Interest Received" description="Ola" transactionID="${id}" ${attrs}/>`;
    const f = flex(
      pln +
        '<CashTransactions>' +
        cash('date="20260102"', '1') +
        cash('settleDate="20260103"', '2') +
        cash('reportDate="20260104"', '3') +
        cash('dateTime="20260105" symbol="KO" isin="US1912161007"', '4') +
        cash('dateTime="20260106" levelOfDetail="SUMMARY"', '5') +
        '</CashTransactions>',
    );
    expect(f.ops.map((o) => [o.time, o.symbol, o.name, o.comment])).toEqual([
      ['2026-01-02T00:00:00', null, null, 'Ola'],
      ['2026-01-03T00:00:00', null, null, 'Ola'],
      ['2026-01-04T00:00:00', null, null, 'Ola'],
      ['2026-01-05T00:00:00', 'KO.US', 'Ola', 'Ola'],
    ]);
  });

  it('names splits and other corporate actions however little they say', () => {
    const f = flex(
      pln +
        '<CashTransactions><CashTransaction currency="PLN" amount="1" type="Deposits" dateTime="20260105" transactionID="1"/></CashTransactions>' +
        '<CorporateActions><CorporateAction symbol="XYZ" type="RS" quantity="-9" proceeds="0"/>' +
        '<CorporateAction type="RS"/>' +
        '<CorporateAction actionDescription="ABC SPLIT 3 FOR 1" reportDate="20260601"/>' +
        '<CorporateAction type="TC"/>' +
        '<CorporateAction/>' +
        '<CorporateAction type="TC" levelOfDetail="SUMMARY"/></CorporateActions>',
    );
    expect(f.warnings).toEqual([
      expect.stringContaining('liczbę akcji: XYZ.PL, ?, ? (2026-06-01).'),
      expect.stringContaining('zdarzenia korporacyjne: 2 (np. „TC”)'),
    ]);
  });

  it('decodes entities and reads single-quoted attributes', () => {
    const f = flex(
      pln +
        `<Trades><Trade currency='PLN' assetCategory='STK' symbol='T' description="AT&amp;T &#x41;&#65;&#X42; &copy; &quot;x&apos;" dateTime='20260105' quantity='1' proceeds='-1'/></Trades>`,
    );
    expect(f.ops[0].name).toBe(`AT&T AAB &copy; "x'`);
  });

  it('keeps an entity beyond Unicode as text instead of failing the file', () => {
    const f = flex(
      pln +
        `<Trades><Trade currency='PLN' assetCategory='STK' symbol='T' description="A &#99999999; B" dateTime='20260105' quantity='1' proceeds='-1'/></Trades>`,
    );
    expect(f.ops[0].name).toBe('A &#99999999; B');
  });

  it('says there is no report when the response holds no message', () => {
    expect(() =>
      ibkr.read(text('<FlexStatementResponse><Status>Warn</Status></FlexStatementResponse>')),
    ).toThrow(/„brak raportu”/);
    expect(() => ibkr.read(text('<FlexStatementResponse><ErrorMessage>cut off'))).toThrow(/„brak raportu”/);
    expect(() =>
      ibkr.read(
        text('<FlexStatementResponse><ErrorMessage>A &amp; B</ErrorMessage></FlexStatementResponse>'),
      ),
    ).toThrow(/„A & B”/);
  });

  it('leaves the account empty when the report names none', () => {
    const f = ibkr.read(
      text(
        '<FlexQueryResponse><FlexStatements><FlexStatement><CashTransactions><CashTransaction currency="EUR" fxRateToBase="1" amount="5" type="Deposits" dateTime="20260105"/></CashTransactions></FlexStatement></FlexStatements></FlexQueryResponse>',
      ),
    );
    expect(f).toMatchObject({ account: null, currency: 'EUR', currencyGuessed: true });
  });

  it('reads a CSV without markers, with empty and short rows and sections it does not need', () => {
    const csv = [
      '"U0000000","before any header"',
      '"ClientAccountID","AccountAlias","CurrencyPrimary","Description","DateOpened"',
      '"U0000000","","PLN","Ola","2025-12-15"',
      '"ClientAccountID","CurrencyPrimary","Description","CustomerType"',
      '"U0000000","PLN","Ola","Individual"',
      '',
      '"ClientAccountID","CurrencyPrimary","Symbol","Description","FXRateToBase"',
      '"U0000000","PLN","KO","open position",""',
      '"ClientAccountID","CurrencyPrimary","Symbol","Type","Quantity","Proceeds","Date/Time"',
      '"U0000000","USD","KO","FS","3","0","20260401"',
      '"ClientAccountID","CurrencyPrimary","FXRateToBase","Date/Time","Amount","Type","TransactionID"',
      '"U0000000","PLN","1","20260105","500"',
      '"BOA"',
    ].join('\n');
    const f = ibkr.read(text(csv, 'flex.csv'));
    expect(f).toMatchObject({ account: 'U0000000', currency: 'PLN', currencyGuessed: false });
    expect(f.ops.map((o) => [o.type, o.rawType, o.amount, o.externalId])).toEqual([
      ['other', '', 500, 'row:2026-01-05T00:00:00|||500||0'],
    ]);
    expect(f.warnings).toEqual([
      expect.stringContaining('KO.US (2026-04-01)'),
      expect.stringContaining('Nieznany rodzaj operacji „”'),
    ]);
  });

  it('reads no time from a missing date', () => {
    expect(flexTime(undefined)).toBeNull();
    expect(flexTime(' 20260329;023000 ')).toBe('2026-03-29T02:30:00');
    expect(flexTime('20261025;0230')).toBe('2026-10-25T02:30:00');
  });
});
