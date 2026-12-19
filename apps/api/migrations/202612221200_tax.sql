CREATE TABLE tax_years (
  user_id       bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  year          integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  pit8c_revenue numeric(14, 2) CHECK (pit8c_revenue >= 0),
  pit8c_cost    numeric(14, 2) CHECK (pit8c_cost >= 0),
  PRIMARY KEY (user_id, year)
);

CREATE TABLE tax_losses (
  user_id  bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  year     integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  amount   numeric(14, 2) NOT NULL CHECK (amount > 0),
  deducted numeric(14, 2) NOT NULL DEFAULT 0 CHECK (deducted >= 0 AND deducted <= amount),
  PRIMARY KEY (user_id, year)
);
