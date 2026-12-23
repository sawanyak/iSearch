-- Up Migration
-- One source type for hand-written careers pages; the reader is chosen by host name, so new sites need no migration.
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss','mihcm','rootcode','workday','smartrecruiters','custom'));

-- Down Migration
-- Any custom sources (and the jobs they brought in) have to go before the old rule can be restored.
delete from company_sources where type = 'custom';
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss','mihcm','rootcode','workday','smartrecruiters'));
