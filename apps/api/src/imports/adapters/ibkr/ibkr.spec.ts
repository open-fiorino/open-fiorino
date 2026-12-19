import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../../testing/xlsx.js';
import { BrokerFormatError, RawFile } from '../adapter.js';
import { bossa } from '../bossa/index.js';
import { detect } from '../index.js';
import { xtb } from '../xtb/index.js';
import { flexTime } from './ibkr-parser.js';
import { ibkr } from './index.js';

const SAMPLES = join(import.meta.dirname, '../../../../../../samples');
const sample = (name: string) => new RawFile(name, readFileSync(join(SAMPLES, name)));
const XML = sample('ibkr-sample.xml');
const CSV = sample('ibkr-sample.csv');
const text = (s: string, name = 'flex.xml') => new RawFile(name, new TextEncoder().encode(s));

const statement = (body: string, account = 'U0000000') =>
  `<FlexQueryResponse queryName="q" type="AF"><FlexStatements count="1"><FlexStatement accountId="${account}" fromDate="20260101" toDate="20261231">${body}</FlexStatement></FlexStatements></FlexQueryResponse>`;

describe('ibkr', () => {
  it('reads trades, commissions and cash in the base currency', () => {
    const f = ibkr.read(XML);
    expect(f).toMatchObject({ account: 'U0000000', currency: 'PLN', currencyGuessed: false, wrapper: null });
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
    expect(ibkr.detect(sample('bossa-sample.csv'))).toBe(0);
    expect(ibkr.detect(sample('xtb-sample.xlsx'))).toBe(0);
    expect(ibkr.detect(new RawFile('xtb.xlsx', xlsx))).toBe(0);
    expect(ibkr.detect(bank)).toBe(0);
    expect(ibkr.detect(new RawFile('x.pdf', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xff])))).toBe(0);
    for (const own of [XML, CSV]) {
      expect(xtb.detect(own)).toBe(0);
      expect(bossa.detect(own)).toBe(0);
      expect(detect(own).map((d) => d.adapter.id)).toEqual(['ibkr']);
    }
  });
});
