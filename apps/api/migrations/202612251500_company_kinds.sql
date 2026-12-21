-- Where a kind of company of the shared list goes in this home; without a row it goes to its starting category.
CREATE TABLE company_kinds (
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  kind         text NOT NULL,
  -- Empty: the kind was taken out and leads nowhere.
  category_id  bigint REFERENCES categories ON DELETE CASCADE,
  PRIMARY KEY (household_id, kind)
);
CREATE INDEX company_kinds_category ON company_kinds (category_id);
