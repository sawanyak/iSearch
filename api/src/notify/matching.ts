// Rule-based match score, 0 to 100:
//   role 40  +  skills 30  +  location & work mode 20  +  job type 10
// Unknown data on either side gets a neutral (partial) score rather than zero, so sparse postings aren't buried.
export type MatchProfile = {
  roles: string[]; skills: string[]; locations: string[]; work_modes: string[]; job_types: string[];
  experience_level?: string;
};
export type MatchJob = {
  title: string; normalized_role: string | null; skills: string[]; location: string | null;
  work_mode: string | null; job_type: string | null; level: string | null;
};
export type Match = { score: number; reasons: string[] };

const GENERIC_DEV = new Set(['frontend developer', 'backend developer', 'full stack developer', 'mobile developer']);
const STOP = new Set(['a', 'an', 'the', 'and', 'of', 'for', 'to', 'in']);
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9+#.]+/).filter((t) => t && !STOP.has(t));

function roleScore(p: MatchProfile, j: MatchJob): { pts: number; reason?: string } {
  if (!p.roles.length) return { pts: 20 };
  const title = j.title.toLowerCase();
  let best = 0; let why: string | undefined;
  for (const role of p.roles) {
    let pts = 0;
    if (j.normalized_role === role || title.includes(role)) pts = 40;
    else {
      const rt = tokens(role); const tt = new Set(tokens(j.title));
      const overlap = rt.filter((t) => tt.has(t)).length;
      if (rt.length && overlap / rt.length >= 0.5) pts = 24;
      else if (j.normalized_role === 'software engineer' && GENERIC_DEV.has(role)) pts = 20;
    }
    if (pts > best) { best = pts; why = pts >= 40 ? `Role: ${role}` : `Related to ${role}`; }
  }
  return { pts: best, reason: why };
}

function skillScore(p: MatchProfile, j: MatchJob): { pts: number; reason?: string } {
  if (!p.skills.length || !j.skills.length) return { pts: 10 };
  const mine = new Set(p.skills);
  const hit = j.skills.filter((s) => mine.has(s));
  const pts = Math.round(30 * Math.min(1, hit.length / Math.min(j.skills.length, 4)));
  return { pts, reason: hit.length ? `Skills: ${hit.slice(0, 4).join(', ')}` : undefined };
}

function placeScore(p: MatchProfile, j: MatchJob): { pts: number; reasons: string[] } {
  const reasons: string[] = [];
  let pts = 0;
  const loc = (j.location ?? '').toLowerCase();
  if (!p.locations.length) pts += 5;
  else if (p.locations.some((l) => l !== 'remote' && loc.includes(l)) || (j.work_mode === 'remote' && p.locations.includes('remote'))) {
    pts += 10; reasons.push(`Location: ${j.location ?? 'remote'}`);
  }
  if (!p.work_modes.length) pts += 5;
  else if (!j.work_mode) pts += 4;
  else if (p.work_modes.includes(j.work_mode)) { pts += 10; reasons.push(`Work mode: ${j.work_mode}`); }
  return { pts, reasons };
}

function typeScore(p: MatchProfile, j: MatchJob): { pts: number; reason?: string } {
  if (!j.job_type || j.job_type === 'other') return { pts: p.job_types.length ? 2 : 4 };
  if (!p.job_types.length) return { pts: 5 };
  return p.job_types.includes(j.job_type) ? { pts: 10, reason: `Type: ${j.job_type}` } : { pts: 0 };
}

export function scoreJob(p: MatchProfile, j: MatchJob): Match {
  const r = roleScore(p, j), s = skillScore(p, j), pl = placeScore(p, j), t = typeScore(p, j);
  let score = r.pts + s.pts + pl.pts + t.pts;
  // This portal is for undergraduates and new graduates: senior roles are rarely a fit.
  if (j.level === 'senior') score = Math.round(score * 0.3);
  const reasons = [r.reason, s.reason, ...pl.reasons, t.reason].filter((x): x is string => !!x);
  return { score: Math.max(0, Math.min(100, score)), reasons };
}
