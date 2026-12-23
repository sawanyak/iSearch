export type NormalizedJob = {
  externalId: string;
  title: string;
  description: string | null;
  location: string | null;
  applyUrl: string;
  postedAt: Date | null;
  validThrough: Date | null;
  remote?: boolean; // source explicitly says remote
};

export type SourceType = 'greenhouse' | 'lever' | 'workable' | 'jsonld' | 'rss' | 'mihcm' | 'rootcode' | 'workday' | 'smartrecruiters' | 'custom';

export type Source = { id: number; company_id: number; type: SourceType; url: string };
