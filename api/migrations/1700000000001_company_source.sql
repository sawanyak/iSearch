-- Up Migration
alter table companies add column source text, add column review_note text;

-- Down Migration
alter table companies drop column source, drop column review_note;
