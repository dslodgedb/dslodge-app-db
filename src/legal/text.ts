import type { Company } from "./company";

export type LegalSlug = "privacy" | "cookies" | "terms" | "accessibility";
export type Block = string | { list: string[] } | { table: { head: string[]; rows: string[][] } };
export interface LegalDoc { title: string; intro: string; sections: { heading: string; blocks: Block[] }[] }

const APP = "the 47/48 Amiens & Connolly Lodge system";

/** Tudo o que o app grava no aparelho. Mudou uma chave no código? Atualize aqui (o teste confere). */
export const DEVICE_STORAGE: { key: string; purpose: string; kept: string }[] = [
  { key: "dslodge.auth", purpose: "Keeps you signed in.", kept: "Until you sign out" },
  { key: "continuity.snapshot", purpose: "Copy of who is in each bed, for fire roll call when the internet is down. Contains resident names, dates of birth and PASS IDs.", kept: "Replaced every hour while the app is open. Deleted when a manager signs out or a different account opens the system. A house account keeps it on the reception computer after sign-out" },
  { key: "ui.theme, ui.rail, dslodge.locale", purpose: "Remember the light or dark theme, the menu size and the language you chose.", kept: "Until you clear the browser" },
  { key: "lodge.active, lodge.start, nav.open, home.period, home.collapsed", purpose: "Remember the house you are working in, open menu groups and Home panels.", kept: "Until you clear the browser" },
  { key: "tasks.snooze, seen.review, maint.reminder.until", purpose: "Stop the same reminder from appearing again after you choose Later.", kept: "Until you close the tab" },
  { key: "shell-v1 (app files)", purpose: "App files that let the system open without internet. No resident data.", kept: "Replaced when the app is updated" },
];

export function legalDocs(c: Company): Record<LegalSlug, LegalDoc> {
  const who = c.legalName ?? "[company name]";
  const mail = c.privacyEmail ?? "[privacy email]";
  const gap = (v: string | null, what: string) => v ?? `[${what}]`;
  const identity: Block = { list: [
    `${who}, ${gap(c.legalForm, "legal form")}`,
    `Registered in ${gap(c.registeredIn, "place of registration")}, number ${gap(c.registrationNumber, "registration number")}`,
    `Registered office: ${gap(c.registeredOffice, "registered office")}`,
    `Privacy contact: ${mail}${c.phone ? `, ${c.phone}` : ""}`,
    ...(c.dpo ? [`Data Protection Officer: ${c.dpo}`] : []),
  ] };

  return {
    privacy: {
      title: "Privacy notice",
      intro: `This notice explains how ${who} uses personal data in ${APP}. It covers residents and people who work in the houses. It follows the General Data Protection Regulation (GDPR) and the Data Protection Act 2018.`,
      sections: [
        { heading: "Who is responsible", blocks: [`${who} decides how and why the data is used (the data controller).`, identity, ...(c.jointController ? [`${c.jointController} shares responsibility for some resident data.`] : [])] },
        { heading: "What we record about residents", blocks: [{ list: [
          "Name, date of birth and PASS ID.",
          "House, room and bed, with arrival, transfer and departure dates.",
          "Presence checks, absences and nights not stayed.",
          "Use of services: dinner, laundry and linen.",
          "Handover reports, warnings, cancelled beds and re-entry restrictions.",
        ] }, "We get this from you, from staff in the house and from the service that refers you."] },
        { heading: "What we record about staff", blocks: [{ list: [
          "Name, work email, role and house.",
          "Roster, hours worked and holidays.",
          "Reports, checks and tasks you sign, and a history of changes made in the system.",
          "For managers who turn on alerts, the device address used to send them.",
        ] }] },
        { heading: "Why we use it and our legal basis", blocks: [{ table: { head: ["Purpose", "Legal basis"], rows: [
          ["Give residents a bed and the services of the house", "Legitimate interests in running the accommodation, or a contract with you"],
          ["Know who is in the building, including in a fire", "Legal obligations on safety, and the vital interests of the people there"],
          ["Record incidents, warnings and maintenance", "Legitimate interests in keeping everyone safe, and legal claims"],
          ["Plan rosters and record hours and leave", "Employment contract and legal obligations on working time"],
          ["Protect accounts and investigate misuse", "Legitimate interests in keeping the system secure"],
        ] } }, "We do not rely on consent for these uses. You can object to any use based on legitimate interests."] },
        { heading: "Health and other sensitive information", blocks: ["A report may mention health when it matters for someone's safety, for example when an ambulance is called. Staff must record only what is needed. We use this information only where data protection law allows it, such as to protect life or to deal with legal claims."] },
        { heading: "Who can see it", blocks: [{ list: [
          "Reception staff see their own house. Managers see both houses.",
          "Supabase hosts the database in Ireland. Vercel hosts the app. Google delivers sign-in emails.",
          "Apple or Google carry alerts to managers' phones. An alert can include a name and a short extract of a report.",
          "Emergency services, An Garda Síochána, funders or courts receive data only when the law allows or requires it.",
        ] }, "We do not sell personal data or use it for advertising."] },
        { heading: "Transfers outside Europe", blocks: ["Some suppliers belong to groups based in the United States. If data is accessed from outside the European Economic Area, it is protected by an adequacy decision or by standard contractual clauses. Ask us for a copy."] },
        { heading: "How long we keep it", blocks: [{ table: { head: ["Data", "Kept for"], rows: [
          ["Resident records", gap(c.retention.residents, "period")],
          ["Incident reports and warnings", gap(c.retention.incidents, "period")],
          ["Rosters, hours and leave", gap(c.retention.staff, "period")],
          ["Access and change history", gap(c.retention.audit, "period")],
        ] } }] },
        { heading: "Decisions about you", blocks: ["People make the decisions about beds, warnings and restrictions. The system counts and highlights records, and does not decide on its own. Personal data is not sent to artificial intelligence services."] },
        { heading: "Your rights", blocks: [{ list: [
          "Get a copy of your data.",
          "Correct data that is wrong.",
          "Ask us to delete data or limit its use.",
          "Object to how we use it.",
          "Receive data you gave us in a format you can reuse, where this right applies.",
        ] }, `Email ${mail} or ask at reception. It is free. We reply within one month. For a complex request we may need up to two more months and will tell you why.`] },
        { heading: "Complaints", blocks: ["Please contact us first so we can fix the problem. You can also complain to the Data Protection Commission, 6 Pembroke Row, Dublin 2, D02 X963, or at dataprotection.ie."] },
      ],
    },
    cookies: {
      title: "Cookies and device storage",
      intro: "The system does not use advertising, analytics or tracking cookies. It stores a few items in your browser so that it can work.",
      sections: [
        { heading: "What is stored", blocks: [{ table: { head: ["Item", "Purpose", "Kept"], rows: DEVICE_STORAGE.map((d) => [d.key, d.purpose, d.kept]) } }] },
        { heading: "Why there is no consent banner", blocks: ["Irish law requires consent before storing information on a device, except when the storage is strictly necessary for a service the user asked for. These items sign you in, keep the fire roll call available or remember a choice you made. If we ever add analytics or advertising, we will ask for consent first and nothing optional will run before you accept."] },
        { heading: "Alerts on your phone", blocks: ["Managers can choose to receive alerts. The browser asks for permission first. You can turn alerts off in Notifications or in your phone settings."] },
        { heading: "How to remove it", blocks: ["Sign out, then clear the site data in your browser settings. You will need to sign in again and your display choices will be reset."] },
      ],
    },
    terms: {
      title: "Terms of use",
      intro: `These terms apply to everyone who uses ${APP}. The system is for authorised staff of ${who}. It is not offered to the public.`,
      sections: [
        { heading: "Who provides the system", blocks: [identity] },
        { heading: "Your account", blocks: [{ list: [
          "Use only the account you were given and keep its password private.",
          "On a shared house account, always choose your own name as the author of a record.",
          "Lock or sign out of any device that other people can reach.",
          "Tell a manager at once if a password or device is lost, or if you see something unusual.",
        ] }] },
        { heading: "Using resident data", blocks: [{ list: [
          "Open and record only what you need for your work.",
          "Write facts. Avoid opinions, and include health details only when they matter for safety.",
          "Do not copy, photograph or share records outside the system unless a manager approves it.",
          "Confidentiality continues after you stop working in the houses.",
        ] }] },
        { heading: "Not allowed", blocks: [{ list: [
          "Entering information you know is false.",
          "Trying to reach data or functions you have no permission for.",
          "Testing, copying or disrupting the system without written permission.",
        ] }] },
        { heading: "Emergencies", blocks: ["The system does not contact the emergency services. In an emergency, call 999 or 112 first and record it afterwards."] },
        { heading: "Availability", blocks: ["We work to keep the system available but cannot promise that it will never stop. If it is unavailable, use the offline continuity sheet and paper records, then enter them later."] },
        { heading: "Activity records", blocks: ["The system records who changes data and who opens a resident's profile. Managers use these records for security, to correct mistakes and to look into complaints. The privacy notice explains more."] },
        { heading: "Ownership", blocks: [`The system and its content belong to ${who} or its licensors. Product and shop names, such as Tesco, belong to their owners. Their use here only identifies the goods we buy and does not mean they endorse the system.`] },
        { heading: "Liability and law", blocks: ["Nothing in these terms limits rights that the law does not allow to be limited, including employment and data protection rights. Irish law applies and the Irish courts have jurisdiction."] },
        { heading: "Changes", blocks: ["We will tell users about important changes before they take effect."] },
      ],
    },
    accessibility: {
      title: "Accessibility statement",
      intro: "We want everyone on the team to be able to use the system. Our target is the Web Content Accessibility Guidelines (WCAG) 2.2, level AA.",
      sections: [
        { heading: "How we check", blocks: ["We run automated tests on every main screen, in light and dark themes. Automated tests find only part of the problems. A full review with a screen reader and with people who have disabilities has not been done yet, so we do not claim full conformity."] },
        { heading: "What helps", blocks: [{ list: [
          "Light and dark themes with readable contrast.",
          "Text and icons together, so colour is not the only signal.",
          "Screens that adapt to phones and to larger text.",
          "Reduced motion when your device asks for it.",
        ] }] },
        { heading: "Known limits", blocks: [{ list: ["The Bed Map, Roster and Holidays calendar show a lot of information and can be slow to use with a screen reader."] }] },
        { heading: "Tell us about a problem", blocks: [`Email ${mail} or tell a manager. Say which screen you were on and what happened. We can give you the information in another format.`] },
      ],
    },
  };
}
