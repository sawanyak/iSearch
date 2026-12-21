-- Up Migration
-- Allow Rootcode's own careers endpoint as a job source type.
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss','mihcm','rootcode'));

-- Down Migration
-- Any Rootcode sources (and the jobs they brought in) have to go before the old rule can be restored.
delete from company_sources where type = 'rootcode';
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss','mihcm'));
