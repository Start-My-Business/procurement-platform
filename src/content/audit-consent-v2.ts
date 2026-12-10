// The data notice shown before the business health audit ("Your data, your choice"), from
// docs/reference/health-audit.html. Changed where the prototype describes things this build
// doesn't do (it lists UK IPO and "other public sources"; we check Companies House, the website
// and DNS records), and to say how long a signed-out audit is kept (docs/DECISIONS.md, P3-2).
// Version 2 (P3-26, P3-27): everything free works without an account and is kept 12 months after
// the last visit; and it says what happens to a connected website’s login.
// The exact text agreed to is stored with each consent record. Change it only by adding a new
// version.
export const AUDIT_CONSENT_VERSION = "audit-2.0";

export const AUDIT_CONSENT = {
  title: "Your data, your choice",
  intro: "Before we run your business health audit, we need your consent to process your data under UK GDPR and the Data Protection Act 2018.",
  heading: "What we process and why",
  items: [
    {
      title: "Company & public business information",
      text: "Company name, registration number and publicly available data from Companies House, your website and your domain’s email records, to generate your audit report.",
    },
    {
      title: "Platform usage & audit history",
      text: "Your audit results and procurement activity, to provide your personalised dashboard and to improve SMB platform services. We act as data controller. If you use the audit without an account, it’s saved against this browser and deleted 12 months after your last visit.",
    },
    {
      title: "Procurement & supplier engagement",
      text: "If you connect your website, we keep its login encrypted and use it only to make the fixes you approve. You can disconnect at any time. When you raise a procurement job, relevant details are shared with the matched approved supplier solely to deliver the service, under our Master Services Agreement which includes full GDPR obligations.",
    },
  ],
  footer:
    "Data is held on UK/EEA servers. We will never sell your data. You may request access, correction or deletion at any time: privacy@startmybusiness.com. See our Privacy Policy for full details.",
  agree: "I agree, start my audit",
  decline: "Decline",
};

/** The full wording as one string, stored with the consent record. */
export const auditConsentText = () =>
  [AUDIT_CONSENT.title, AUDIT_CONSENT.intro, AUDIT_CONSENT.heading, ...AUDIT_CONSENT.items.map((i) => `${i.title}: ${i.text}`), AUDIT_CONSENT.footer].join("\n\n");
