-- Up Migration
-- Allow MiHCM career portals as a job source type.
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss','mihcm'));

-- Down Migration
-- Any MiHCM sources (and the jobs they brought in) have to go before the old rule can be restored.
delete from company_sources where type = 'mihcm';
alter table company_sources drop constraint company_sources_type_check;
alter table company_sources add constraint company_sources_type_check
  check (type in ('greenhouse','lever','workable','jsonld','rss'));
