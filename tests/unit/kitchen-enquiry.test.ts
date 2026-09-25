/**
 * The made-to-measure enquiry.
 *
 * `/kitchen-design` was the site's flagship call to action and, until this
 * page, a 404 from nine places — including the recovery link on the 404 page
 * itself. The tests here cover the three things most likely to go quietly
 * wrong now that it exists.
 *
 *  1. **The lossy fold.** `kitchen_requests` predates this form and has no
 *     column for four of the eight answers, so `composeNotes` folds them into
 *     `notes`. A fold that silently dropped an answer would be invisible until
 *     a customer asked why nobody mentioned their dishwasher.
 *  2. **Label coverage.** Adding a value to a schema enum without labelling it
 *     would show `MDF_GLOSS` to a customer. The type system already refuses
 *     that; this proves it at runtime too, and pins the *order* customers see.
 *  3. **Two promises this page must not make.** No duration, and exactly eight
 *     questions — because the homepage tells people there are eight.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  APPLIANCE_CHOICES,
  KITCHEN_LAYOUTS,
  KITCHEN_MATERIALS,
  KITCHEN_STYLES,
  KITCHEN_TIMELINES,
  LAYOUT_CHOICES,
  MATERIAL_CHOICES,
  STYLE_CHOICES,
  TIMELINE_CHOICES,
  labelFor,
  parseAmount,
} from '@/lib/kitchen';
import {
  kitchenEnquirySchema,
  type KitchenEnquiryInput,
} from '@/lib/validation';
import { composeNotes } from '@/server/kitchen';

const ROOT = process.cwd();
const PAGE = join(ROOT, 'src/app/kitchen-design/page.tsx');
const FORM = join(ROOT, 'src/app/kitchen-design/KitchenEnquiryForm.tsx');
const SENT = join(ROOT, 'src/app/kitchen-design/sent/page.tsx');

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Comments are where the reasoning lives; only shipped copy is in scope. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
}

/** A minimal valid enquiry: the two answers the form actually requires. */
function enquiry(over: Partial<KitchenEnquiryInput> = {}): KitchenEnquiryInput {
  const parsed = kitchenEnquirySchema.parse({
    layout: 'L_SHAPE',
    contactName: 'Adaeze Okonkwo',
    contactPhone: '08031234567',
    appliances: [],
    mediaIds: [],
    ...over,
  });
  return parsed;
}

describe('answers with no column of their own survive in the notes', () => {
  it('folds the timeline, the appliances and the place, customer words last', () => {
    const notes = composeNotes(
      enquiry({
        timeline: 'ONE_TO_THREE_MONTHS',
        appliances: ['Oven', 'Dishwasher'],
        state: 'Lagos',
        city: 'Lekki',
        notes: 'There is a window over the sink.',
      }),
    );

    expect(notes).toBe(
      [
        'Timeline: In 1 to 3 months',
        'Appliances to allow for: Oven, Dishwasher',
        'Where: Lekki, Lagos',
        '',
        'There is a window over the sink.',
      ].join('\n'),
    );
  });

  it('keeps every appliance that was ticked', () => {
    const notes = composeNotes(enquiry({ appliances: [...APPLIANCE_CHOICES] }));
    for (const appliance of APPLIANCE_CHOICES) {
      expect(notes).toContain(appliance);
    }
  });

  it('writes the timeline as a customer would read it, not as an enum', () => {
    const notes = composeNotes(enquiry({ timeline: 'THREE_TO_SIX_MONTHS' }));
    expect(notes).toBe('Timeline: In 3 to 6 months');
    expect(notes).not.toContain('THREE_TO_SIX_MONTHS');
  });

  it('keeps the state when no city was given, and the city when no state was', () => {
    expect(composeNotes(enquiry({ state: 'Kano' }))).toBe('Where: Kano');
    expect(composeNotes(enquiry({ city: 'Nsukka' }))).toBe('Where: Nsukka');
  });

  it('stores nothing rather than an empty string when there is nothing to say', () => {
    expect(composeNotes(enquiry())).toBeNull();
    expect(composeNotes(enquiry({ notes: '   ' }))).toBeNull();
  });

  it('passes the customer’s own words through untouched', () => {
    const own = 'Budget is tight; please quote laminate as well as gloss.\nTwo doors open inwards.';
    expect(composeNotes(enquiry({ notes: own }))).toBe(own);
  });
});

describe('every value the schema accepts has something a customer can read', () => {
  const lists = [
    ['layout', KITCHEN_LAYOUTS, LAYOUT_CHOICES],
    ['style', KITCHEN_STYLES, STYLE_CHOICES],
    ['material', KITCHEN_MATERIALS, MATERIAL_CHOICES],
    ['timeline', KITCHEN_TIMELINES, TIMELINE_CHOICES],
  ] as const;

  for (const [name, values, choices] of lists) {
    it(`labels every ${name}, in the order the schema declares`, () => {
      expect(choices.map((choice) => choice.value)).toEqual([...values]);
      for (const choice of choices) {
        expect(choice.label.length).toBeGreaterThan(2);
        // A label that is still the enum name has not been written yet.
        expect(choice.label).not.toMatch(/^[A-Z_]+$/);
      }
    });
  }

  it('returns null for a value that is not in the list', () => {
    expect(labelFor(LAYOUT_CHOICES, 'TRIANGULAR')).toBeNull();
    expect(labelFor(LAYOUT_CHOICES, null)).toBeNull();
    expect(labelFor(LAYOUT_CHOICES, undefined)).toBeNull();
  });

  it('keeps every appliance inside the 60 characters the schema allows', () => {
    for (const appliance of APPLIANCE_CHOICES) {
      expect(appliance.length).toBeLessThanOrEqual(60);
    }
    expect(kitchenEnquirySchema.parse({
      layout: 'STRAIGHT',
      contactName: 'Test Person',
      contactPhone: '08031234567',
      appliances: [...APPLIANCE_CHOICES],
      mediaIds: [],
    }).appliances).toEqual([...APPLIANCE_CHOICES]);
  });
});

describe('numbers are read the way they are typed', () => {
  it('accepts the separators people actually use', () => {
    expect(parseAmount('2,000,000')).toBe(2_000_000);
    expect(parseAmount('3 200')).toBe(3200);
    expect(parseAmount(' 2700 ')).toBe(2700);
  });

  it('treats an empty field as no answer, not as zero', () => {
    expect(parseAmount('')).toBeUndefined();
    expect(parseAmount('   ')).toBeUndefined();
  });

  it('reports anything else as invalid rather than guessing', () => {
    expect(parseAmount('about 3 metres')).toBe('invalid');
    expect(parseAmount('3.2')).toBe('invalid');
    expect(parseAmount('-500')).toBe('invalid');
    expect(parseAmount('1e9')).toBe('invalid');
    // Beyond Number.MAX_SAFE_INTEGER: parsing it would lose digits silently.
    expect(parseAmount('99999999999999999999')).toBe('invalid');
  });
});

describe('the page promises only what this system can keep', () => {
  const copy = [PAGE, FORM, SENT].map((path) => stripComments(read(path))).join('\n');

  it('puts no duration on any step', () => {
    // "within 24 hours", "in 3 days", "same day", "2-week turnaround" — every
    // one of these depends on the showroom diary, which this system cannot see.
    const promises = [
      /\bwithin\s+\d+\s*(hour|day|week|working)/i,
      /\b\d+\s*(?:-|\s)?(?:hour|day|week)s?\b\s*(?:turnaround|delivery|response)/i,
      /\bsame[-\s]day\b/i,
      /\b(?:24|48|72)\s*hours?\b/i,
      /\bnext[-\s]day\b/i,
    ];
    for (const promise of promises) {
      expect(copy).not.toMatch(promise);
    }
  });

  it('quotes no price and no discount', () => {
    // The placeholder figures in the budget inputs are the customer's own
    // numbers to type over, not ours to charge — they are the one exception,
    // so the guard looks for a naira amount stated as copy instead.
    expect(copy).not.toMatch(/\bfrom\s*₦\s*[\d,]+/i);
    expect(copy).not.toMatch(/\b\d+\s*%\s*(off|discount)/i);
    expect(copy).not.toMatch(/\bstarting\s+at\b/i);
  });

  it('claims no review, rating or testimonial', () => {
    expect(copy).not.toMatch(/\b(?:5|five)[-\s]star\b/i);
    expect(copy).not.toMatch(/\btestimonial/i);
    expect(copy).not.toMatch(/\bcustomers? (?:say|love|rate)\b/i);
  });

  it('asks exactly the eight questions the homepage says it will', () => {
    const home = stripComments(read(join(ROOT, 'src/app/page.tsx')));
    expect(home).toMatch(/eight short questions/i);

    // The legends are numbered "1." to "8.", which is what a customer counts.
    const numbered = [...stripComments(read(FORM)).matchAll(/legend=["'](\d)\./g)].map((m) => m[1]);
    expect(numbered).toEqual(['1', '3', '4', '6']);

    // Four more are inline <legend> elements rather than a prop.
    const inline = [...stripComments(read(FORM)).matchAll(/<legend[^>]*>\s*(\d)\./g)].map((m) => m[1]);
    expect(inline).toEqual(['2', '5', '7', '8']);

    expect([...numbered, ...inline].sort()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it('scans the files it means to scan', () => {
    expect(copy).toContain('A kitchen built for your room');
    expect(copy).toContain('We have your request');
    expect(copy).toContain('What shape is the kitchen?');
  });
});

/**
 * The enquiry form is a client component, so every module it can reach is
 * downloaded by the customer. `zod` is 13 kB gzipped and the schemas are
 * evaluated at module scope, so a single value import of an enum array from
 * `validation.ts` pulled the whole library into the bundle and made
 * `/kitchen-design` the only route in the app that shipped it — on the page
 * the brief cares most about, for a customer on 4G.
 *
 * The server action is deliberately not checked here: `_actions/kitchen.ts`
 * imports the schema and should, because Next strips `'use server'` modules
 * from the client bundle and replaces them with a fetch stub.
 */
describe('client bundle weight', () => {
  const CLIENT_REACHABLE = ['src/lib/kitchen.ts', 'src/lib/kitchen-state.ts'];

  for (const file of CLIENT_REACHABLE) {
    it(`${file} stays free of zod, directly or through validation.ts`, () => {
      const source = stripComments(read(join(ROOT, file)));
      const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);

      expect(imports).not.toContain('zod');
      for (const specifier of imports) {
        expect(specifier).not.toMatch(/(^|\/)validation$/);
      }
    });
  }

  it('keeps the option lists in the domain module, not the schema module', () => {
    // If these move back to validation.ts the import edge returns with them.
    const kitchen = stripComments(read(join(ROOT, 'src/lib/kitchen.ts')));
    for (const name of ['KITCHEN_LAYOUTS', 'KITCHEN_STYLES', 'KITCHEN_MATERIALS', 'KITCHEN_TIMELINES']) {
      expect(kitchen).toMatch(new RegExp(`export const ${name}\\b`));
    }

    const validation = stripComments(read(join(ROOT, 'src/lib/validation.ts')));
    expect(validation).toMatch(/from\s+['"]\.\/kitchen['"]/);
  });
});
