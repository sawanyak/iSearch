import * as cheerio from 'cheerio';

export function htmlToText(html: string, max = 8000): string {
  const $ = cheerio.load(html);
  $('script,style,noscript').remove();
  $('br').replaceWith('\n');
  $('p,div,li,h1,h2,h3,h4,tr').each((_, el) => { $(el).append('\n'); });
  return $.root().text().replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim().slice(0, max);
}

const SL_PLACES = /sri\s*lanka|colombo|kandy|galle|jaffna|malabe|rajagiriya|nugegoda|battaramulla|moratuwa|dehiwala|mount lavinia|kotte|negombo|matara|kurunegala|gampaha|maharagama|piliyandala|ratmalana|\bLK\b/i;

/** Keep a job only when it is plausibly in Sri Lanka. Empty location is kept (the company is Sri Lankan). */
export const isSriLankan = (location: string | null) => !location || SL_PLACES.test(location);

export type Classified = {
  jobType: 'internship' | 'graduate' | 'junior' | 'other';
  level: string | null;
  workMode: 'onsite' | 'hybrid' | 'remote' | null;
  skills: string[];
  normalizedRole: string | null;
};

const SKILLS = [
  'javascript', 'typescript', 'react', 'angular', 'vue', 'next.js', 'node.js', 'express', 'nestjs', 'python', 'django', 'flask',
  'fastapi', 'java', 'spring', 'spring boot', 'c#', '.net', 'c++', 'go', 'golang', 'rust', 'php', 'laravel', 'ruby', 'kotlin', 'swift',
  'flutter', 'dart', 'react native', 'android', 'ios', 'sql', 'postgresql', 'mysql', 'mongodb', 'redis', 'graphql', 'rest', 'docker',
  'kubernetes', 'aws', 'azure', 'gcp', 'terraform', 'linux', 'git', 'ci/cd', 'jenkins', 'selenium', 'cypress', 'playwright', 'jest',
  'figma', 'ux', 'machine learning', 'data science', 'spark', 'kafka', 'airflow', 'power bi', 'tableau', 'excel', 'html', 'css',
  'tailwind', 'wordpress', 'salesforce', 'sap', 'agile', 'scrum', 'jira',
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// Word-ish boundaries that also work for tokens like c#, .net and ci/cd.
const SKILL_RES = SKILLS.map((s) => [s, new RegExp(`(?<![a-z0-9+#.])${esc(s)}(?![a-z0-9+#])`, 'i')] as const);

const ROLES: [string, RegExp][] = [
  ['full stack developer', /full[\s-]?stack/i],
  ['frontend developer', /front[\s-]?end|react developer|angular developer|ui developer/i],
  ['backend developer', /back[\s-]?end|node(\.js)? developer|java developer|python developer|\.net developer|api developer/i],
  ['mobile developer', /mobile|android|ios developer|flutter|react native/i],
  ['qa engineer', /\bqa\b|quality assurance|software tester|test engineer|sdet|automation engineer/i],
  ['devops engineer', /devops|site reliability|\bsre\b|cloud engineer|platform engineer|infrastructure engineer/i],
  ['data engineer', /data engineer|etl|big data/i],
  ['data scientist', /data scien|machine learning|\bml\b|\bai\b engineer|ai\/ml/i],
  ['ui/ux designer', /ui\/ux|ux designer|ui designer|product designer|ux researcher/i],
  ['business analyst', /business analyst|\bba\b|product analyst/i],
  ['software engineer', /software engineer|software developer|developer|programmer|engineer/i],
];

export function classify(input: { title: string; description?: string | null; location?: string | null; remote?: boolean }): Classified {
  const title = input.title;
  const body = `${title}\n${input.description ?? ''}`;

  let jobType: Classified['jobType'] = 'other';
  let level: string | null = null;
  if (/\b(intern(ship)?|trainee|apprentice)\b/i.test(title)) { jobType = 'internship'; level = 'intern'; }
  else if (/\b(graduate|fresher|new grad|associate)\b/i.test(title)) { jobType = 'graduate'; level = 'graduate'; }
  else if (/\b(junior|jr\.?|entry[\s-]level)\b/i.test(title)) { jobType = 'junior'; level = 'junior'; }
  else if (/\b(senior|sr\.?|lead|principal|staff|head|manager|architect|director)\b/i.test(title)) level = 'senior';

  let workMode: Classified['workMode'] = null;
  const loc = `${input.location ?? ''}`;
  if (/hybrid/i.test(`${title} ${loc}`) || /hybrid/i.test(body)) workMode = 'hybrid';
  else if (input.remote || /\bremote\b|work from home|\bwfh\b/i.test(`${title} ${loc}`)) workMode = 'remote';
  else if (/on[\s-]?site|in[\s-]office/i.test(body)) workMode = 'onsite';

  const skills = SKILL_RES.filter(([, re]) => re.test(body)).map(([s]) => s);
  const normalizedRole = ROLES.find(([, re]) => re.test(title))?.[0] ?? null;
  return { jobType, level, workMode, skills: [...new Set(skills)].slice(0, 20), normalizedRole };
}
