CREATE TABLE imports (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  kind       text NOT NULL,
  filename   text NOT NULL,
  rows_new   integer NOT NULL DEFAULT 0,
  rows_dup   integer NOT NULL DEFAULT 0,
  date_from  date,
  date_to    date,
  warnings   jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE broker_accounts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  broker     text NOT NULL DEFAULT 'XTB',
  number     text NOT NULL,
  name       text NOT NULL,
  currency   char(3) NOT NULL DEFAULT 'PLN',
  wrapper    text NOT NULL DEFAULT 'regular' CHECK (wrapper IN ('regular', 'ike', 'ikze')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, broker, number)
);

CREATE TABLE instruments (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  symbol       text NOT NULL UNIQUE,
  name         text NOT NULL,
  currency     text,
  yahoo_symbol text,
  price_status text NOT NULL DEFAULT 'pending' CHECK (price_status IN ('pending', 'ok', 'missing', 'error')),
  prices_from  date,
  synced_at    timestamptz
);

CREATE TABLE broker_ops (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  account_id    bigint NOT NULL REFERENCES broker_accounts ON DELETE CASCADE,
  instrument_id bigint REFERENCES instruments,
  import_id     bigint REFERENCES imports ON DELETE SET NULL,
  source        text NOT NULL CHECK (source IN ('xtb', 'manual', 'mcp')),
  external_id   text NOT NULL,
  type          text NOT NULL CHECK (type IN
    ('buy', 'sell', 'dividend', 'tax', 'fee', 'interest', 'deposit', 'withdrawal', 'cfd', 'other')),
  raw_type      text NOT NULL DEFAULT '',
  time          timestamp NOT NULL,
  quantity      numeric(24, 8),
  price         numeric(20, 6),
  amount        numeric(18, 2) NOT NULL,
  comment       text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, external_id, type)
);
CREATE INDEX broker_ops_user ON broker_ops (user_id, time);
CREATE INDEX broker_ops_instrument ON broker_ops (instrument_id, time);

CREATE TABLE prices (
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  date          date NOT NULL,
  close         double precision NOT NULL,
  PRIMARY KEY (instrument_id, date)
);

CREATE TABLE splits (
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  date          date NOT NULL,
  ratio         double precision NOT NULL,
  PRIMARY KEY (instrument_id, date)
);

CREATE TABLE fx_rates (
  currency char(3) NOT NULL,
  date     date NOT NULL,
  rate     double precision NOT NULL,
  PRIMARY KEY (currency, date)
);
