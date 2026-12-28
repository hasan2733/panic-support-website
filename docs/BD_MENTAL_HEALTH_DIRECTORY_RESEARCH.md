# Bangladesh psychologist / doctor directory research (#561)

Research date: **2026-12-28**. Scope: what can be listed in a future
professional-care directory inside the app, which sources are strong enough to
verify a listing, what consent is required, and how often to re-check.

This change is **research and source review only**. It does **not** add a new
user-facing directory, a new crisis number, or any individual clinician
listing. That is deliberate: no source reviewed here publishes contactable
individual psychologists or doctors with clear consent to be listed in a
third-party app.

## Hard constraints

- **Crisis routing does not change.** `999` stays first. `Kaan Pete Roi`
  (`09612-119911`, daily `3pm–3am`, not free, not 24/7) stays second in fixed
  companion crisis copy.
- **No invented listings.** A listing needs a readable primary source for every
  factual field, plus a consent status. If a field is not stated by the source,
  the directory says “not published” or “ask the provider”; it does not guess.
- **No LLM exposure.** Professional-care listings must never enter the
  companion RAG corpus, prompt, or LLM-visible number allowlist. Only `999` and
  `09612-119911` may reach model output; directory data belongs in fixed app
  data after maintainer review.
- **EN default, BN `আপনি`.** Any later UI must open in English and use the
  respectful Bangla register, like the rest of the app.
- **Free app, no keys.** No paid API, map, or directory key may be required to
  ship or use the directory.

## Sources reviewed

| Source                                                                                                                                                                      | What it supports                                                                                                                                                                                                                         | What it does **not** support                                                                              | Access on 2026-12-28   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| [Bangladesh Psychological Association (BPA) — About](https://bpa.org.bd/page.php?slug=about-us)                                                                             | National professional/academic psychology body; registered with the Ministry of Social Welfare; members work in clinical, counselling, educational and other psychology fields; **voluntary body, not a statutory licensing regulator**. | It does not publish a public, consented list of practising clinicians with service contact details.       | 200, readable          |
| [BPA — Code of Ethics and Conduct](https://bpa.org.bd/page.php?slug=ethical-guideline)                                                                                      | Informed consent, privacy/confidentiality, competence, transparent fee disclosure, accurate and up-to-date information. These are the consent and accuracy rules a listing must follow.                                                  | It is not a per-person credential lookup.                                                                 | 200, readable          |
| [BPA — Contact](https://bpa.org.bd/page.php?slug=contact)                                                                                                                   | Association office contact only: New Market, Dhaka; `bpa.office72@gmail.com`; `01882-069409`.                                                                                                                                            | It is not a crisis line, clinic, or individual referral line. Do not treat it as one.                     | 200, readable          |
| [Bangladesh Medical University (BMU) — Contact](https://www.bmu.ac.bd/contact)                                                                                              | Public university/hospital address and telephone exchange: Shahbag, Dhaka; `+88-02-55165761-4`, `+88 01958-625010`.                                                                                                                      | No psychiatry OPD schedule, consultation fee, or individual doctor contact.                               | 200, readable          |
| [BMU — MD programme list](https://www.bmu.ac.bd/courses/md)                                                                                                                 | Psychiatry and Child & Adolescent Psychiatry are listed as MD disciplines. This confirms an academic psychiatry department exists, not a patient-facing service listing.                                                                 | No clinic hours, fees, or named clinicians.                                                               | 200, readable          |
| [National Institute of Mental Health (NIMH), Dhaka](https://nimh.gov.bd/)                                                                                                   | Existing app entry: government mental-health hospital contact `01340-337733`, already verified 2026-12-26.                                                                                                                               | The site was unreachable on 2026-12-28 (HTTP 522 / no response), so no new claim was added.               | **Blocked**            |
| [Bangladesh government emergency-call-centre listing](https://jaintiapur.sylhet.gov.bd/pages/static-pages/6a358d2850a67beec2126b1b)                                         | 999 (24h, toll-free); 16263 doctor consultations at `2 taka 45 paisa per minute`; 109 and 1098 (24h, toll-free).                                                                                                                         | It does not give 16263 hours, a psychiatry directory, or individual clinician details.                    | 200, readable          |
| [Moner Bondhu official website](https://monerbondhu.com/)                                                                                                                   | Private counselling service; `+88 01776632344`; online and in-person sessions; 24/7 help claim; Bangla and English counsellors.                                                                                                          | No published session fee, no named clinician list with consent, no guarantee of a doctor or psychiatrist. | 200, readable          |
| [The Daily Star — Kaan Pete Roi report, 18 May 2024](https://www.thedailystar.net/life-living/news/suicide-prevention-helpline-kaan-pete-roi-10-years-and-counting-3612786) | `09612-119911`, daily `3pm–3am`, confidential volunteer emotional support.                                                                                                                                                               | Not a psychologist/doctor directory; no free-call claim; not 24/7.                                        | 200, readable          |
| [Bangladesh Medical and Dental Council (BMDC)](https://bmdc.org.bd/)                                                                                                        | Intended regulator for doctor registration checks.                                                                                                                                                                                       | Blocked by Cloudflare from this environment (403); no registration lookup performed.                      | **Blocked**            |
| `bdnews24.com/health/imgu0p6zxc` (previous 16263 source)                                                                                                                    | Earlier report used by the app.                                                                                                                                                                                                          | Returned 403 on 2026-12-28; superseded by the official government listing.                                | **Blocked / not used** |

The BPA “Life Members” page was opened during research. It is a membership list,
not a consent-to-publish directory, and it does not provide service contact
details for the public. **No names, mobile numbers, or member records from that
page were copied into this repository.** Scraping a professional-body member
list is not consent.

## What is verified, and what is not

### Verified enough for a source record

- 999: government listing says 24 hours, toll-free, police/fire/ambulance.
- 16263: government listing says doctor consultation; `2 taka 45 paisa per
minute`; hours not stated.
- Moner Bondhu: official site publishes `+88 01776632344`, online/in-person
  counselling, and a 24/7 help claim; fees not published.
- BPA: national psychology association and ethics code; office contact; not a
  regulator and not a crisis line.
- BMU: public academic psychiatry training exists; hospital exchange published;
  OPD schedule and fees not published.
- Kaan Pete Roi: number and `3pm–3am` hours; cost not stated; never label free
  or 24/7.

### Not verified, therefore not listed

- Names and direct contacts of individual psychologists, psychiatrists, or
  counsellors. No reviewed source publishes these with consent for third-party
  listing.
- Consultation fees for NIMH, BMU, BPA members, or Moner Bondhu. “Affordable” is
  marketing copy, not a price.
- BMU or NIMH psychiatry OPD days/hours.
- BMDC registration status of any named doctor (portal blocked here).
- “Open now”, “available today”, “free”, “best”, “English-speaking”, or
  “child-friendly” claims unless a source states them for that specific
  service.

## Consent and listing rules

### Organisations first

Phase 1 may list an **organisation or public service** only when all of these
are true:

1. The organisation has a readable official website or a government listing.
2. The listed phone number is published for public contact, not a staff mobile
   leaked into a PDF or social post.
3. The source states the service type. “Hospital” does not become “psychiatry
   OPD” without a psychiatry source.
4. Hours and cost are copied exactly or marked not published. No inferred
   “24/7” from a hospital being open.
5. A maintainer records `source_url`, `source_name`, `verified_on`,
   `verification_method`, and `approved_by`.
6. The listing is reviewed in the admin directory queue before it appears in the
   app.

### Individual clinicians later

An individual psychologist or doctor may be listed only after **explicit written
opt-in** that covers:

- display name and credentials exactly as the clinician wants them shown;
- service type and age groups;
- languages;
- public professional phone/email or booking URL (never a personal home
  address);
- whether fees are shown, and the exact text if so;
- consent to re-confirm every 90 days and to be removed on request;
- acknowledgement that the app is not a crisis service and does not endorse or
  rank clinicians.

For doctors, a BMDC registration check must be completed manually. For
psychologists, BPA membership can be checked but must not be presented as a
statutory licence, because BPA describes itself as a voluntary professional body.
If either check cannot be completed, the listing stays out.

BPA's ethics code supports this approach: it requires informed consent,
confidentiality, competence, and transparent fees. The app should apply the same
standard to its own directory.

## Proposed record shape (for a later implementation)

```ts
type ListingStatus = 'source-reviewed' | 'approved' | 'rejected' | 'expired';
type CostStatus = 'published' | 'not-published' | 'ask-provider';
type AvailabilityStatus = 'published' | 'not-published' | 'ask-provider';
type ConsentStatus =
  'organisation-public-contact' | 'individual-written-opt-in' | 'not-consented';

interface ProfessionalCareListing {
  id: string;
  kind:
    | 'government-hospital'
    | 'academic-psychiatry'
    | 'teleconsultation'
    | 'private-counselling'
    | 'professional-body';
  nameEn: string;
  nameBn: string;
  phone?: string;
  tel?: string;
  sourceName: string;
  sourceUrl: string;
  verifiedOn: string; // ISO date actually read
  verifiedBy: string;
  verificationMethod:
    'official-website' | 'official-list' | 'published-report' | 'direct-call';
  costStatus: CostStatus;
  costTextEn?: string; // only exact published wording; no invented range
  costTextBn?: string;
  availabilityStatus: AvailabilityStatus;
  hoursEn?: string;
  hoursBn?: string;
  consentStatus: ConsentStatus;
  status: ListingStatus;
  approvedBy?: string;
  approvedOn?: string;
  nextReviewDue: string; // verifiedOn + 90 days
}
```

Validation rules for the later implementation:

- `sourceUrl` must be `https://` and readable at verification time.
- `verifiedOn` and `nextReviewDue` must be real ISO dates; `nextReviewDue` is
  exactly 90 days after `verifiedOn`.
- `costStatus: 'published'` requires an exact source-backed amount. No amount is
  allowed for `not-published` or `ask-provider`.
- `availabilityStatus: 'published'` requires source-backed hours. No “24/7” is
  allowed otherwise.
- `consentStatus: 'individual-written-opt-in'` is required for any individual
  clinician record.
- `status: 'approved'` requires a maintainer identity and date.
- The list must not contain `999`; that remains the separate crisis route and
  stays first everywhere.

## Verified source records for a future phase-1 directory

These are **candidates for maintainer review**, not live listings. None is
currently wired into navigation. No individual clinician is included.

| Candidate                    | Kind                        | Public contact                           | Source-backed facts                                                                                              | Not verified                                                                                |
| ---------------------------- | --------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| NIMH Dhaka                   | government hospital         | `01340-337733`                           | Existing government mental-health hospital contact; verified 2026-12-26.                                         | Current site (blocked 2026-12-28), OPD hours, fees, named doctors.                          |
| BMU Department of Psychiatry | academic psychiatry         | `+88-02-55165761-4` (hospital exchange)  | Psychiatry and Child & Adolescent Psychiatry are listed MD disciplines; exchange is the public hospital contact. | OPD days/hours, fees, direct department line, named doctors.                                |
| Shastho Batayon 16263        | government teleconsultation | `16263`                                  | Doctor consultation, including health advice; `2.45 taka/minute` per official listing.                           | Hours, mental-health specialist availability, prescription limits.                          |
| Moner Bondhu                 | private counselling         | `+88 01776632344`                        | Online/in-person counselling; Bangla and English counsellors; 24/7 help claim on site.                           | Session fee, psychiatrist availability, named clinicians with consent.                      |
| BPA                          | professional body           | `bpa.office72@gmail.com`, `01882-069409` | National psychology association; ethics code; office contact.                                                    | Direct care, crisis support, member contact details with consent, statutory licence status. |

Kaan Pete Roi is intentionally **not** in this table: it is an emotional-support
helpline, not a psychologist/doctor directory, and its `3pm–3am`, non-free
status must not be blurred by placing it among clinics.

## Update cadence

- **Every 90 days:** re-read each listing's primary source and re-check number,
  hours, cost, and service status. Update `verifiedOn` only on a successful
  read. This matches the companion helpline expiry in
  `docs/HELPLINE_REVERIFICATION.md`.
- **Every 90 days for individual clinicians:** re-confirm consent as well as
  contact details. Withdraw immediately on request.
- **Immediately:** on a bounced call, returned email, “number not in service”,
  changed fee page, or a credible report that a listing is inaccurate. Hide the
  listing pending review; do not leave a known-bad number visible.
- **Annually:** re-review the source list itself (BPA, BMDC, government listing)
  and the consent wording, even if no listing changed.
- **On expiry:** a listing past `nextReviewDue` is hidden from users until a
  maintainer re-verifies it.

## Why this PR does not add individual clinicians

The gap is real, but the honest conclusion from the sources is that a
third-party app cannot publish individual practitioner contacts from a member
list, a hospital staff page, or a social-media directory without consent. The
next safe step is a maintainer-run opt-in with credential and consent checks,
not a scraped list. That is recorded here so a future implementation does not
mistake “found a name online” for “verified and allowed to list”.

## Evidence log

- BPA about page: accessed 2026-12-28; HTTP 200. States BPA is a voluntary
  professional body, not a statutory regulator, and registered with the Ministry
  of Social Welfare.
- BPA ethics page: accessed 2026-12-28; HTTP 200. Requires informed consent,
  privacy/confidentiality, competence, and transparent fee arrangements.
- BPA contact page: accessed 2026-12-28; HTTP 200. Office contact only.
- BMU contact page: accessed 2026-12-28; HTTP 200. Exchange
  `+88-02-55165761-4`.
- BMU MD page: accessed 2026-12-28; HTTP 200. Lists Psychiatry and Child &
  Adolescent Psychiatry.
- NIMH: attempted 2026-12-28; HTTP 522 / no response.
- BMDC: attempted 2026-12-28; Cloudflare 403. No registration check claimed.
- Government 999/16263/109/1098 listing: accessed 2026-12-28; HTTP 200.
- Moner Bondhu: accessed 2026-12-28; HTTP 200.
- Daily Star Kaan Pete Roi report: accessed 2026-12-28; HTTP 200.
