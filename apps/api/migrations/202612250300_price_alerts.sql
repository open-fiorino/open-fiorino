-- A price a person waits for: a reminder comes with the first daily close at or past it, once.
CREATE TABLE price_alerts (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  direction     text NOT NULL CHECK (direction IN ('above', 'below')),
  -- In the currency of the quotes, for one share as it was on the day `made`; once fired, on the day it fired.
  price         numeric(18, 4) NOT NULL CHECK (price > 0),
  made          date NOT NULL,
  -- When the closes were last compared; newly fetched ones are compared again.
  checked_at    timestamptz,
  fired_on      date,
  fired_close   numeric(18, 4),
  CHECK ((fired_on IS NULL) = (fired_close IS NULL))
);
CREATE INDEX price_alerts_user ON price_alerts (user_id);
CREATE INDEX price_alerts_instrument ON price_alerts (instrument_id);
