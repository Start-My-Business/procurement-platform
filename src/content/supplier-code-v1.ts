// The SMB Supplier Code of Conduct, version 1.0 (1 December 2026), as written by SMB.
// Generated from docs/reference/supplier-code.html (the KPI diagram is left out; section 15's
// signature table is the acceptance form on /supplier/code). Product content: change it only by
// adding a new version, because suppliers accept a specific version.
export type CodeBlock =
  | { t: "h"; text: string }
  | { t: "p"; title?: string; text: string }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "list"; items: string[] };

export const SUPPLIER_CODE_VERSION = "1.0";
export const SUPPLIER_CODE_EFFECTIVE = "2026-12-01";

export const SUPPLIER_CODE_V1: CodeBlock[] = [
  {
    "t": "h",
    "text": "Preamble, Definitions and Scope"
  },
  {
    "t": "p",
    "text": "StartMyBusiness.com Limited (SMB) operates a managed marketplace connecting small and medium-sized businesses (Clients) with professional service providers (Suppliers) across legal, accounting, HR, IT, marketing and other business services. This Code of Conduct sets the minimum standards every Supplier must meet to join and remain on the SMB Approved Supplier Panel. It was developed with reference to the HM Government Supplier Code of Conduct v3 (June 2023), Crown Commercial Services framework requirements, the Lloyd's of London Supplier Code of Conduct 2025, the Bank of England Supplier Code of Practice, and ServiceNow's supplier engagement standards."
  },
  {
    "t": "p",
    "title": "Defined terms used throughout this Code:",
    "text": ""
  },
  {
    "t": "table",
    "head": [
      "Term",
      "Meaning"
    ],
    "rows": [
      [
        "Supplier",
        "Any individual, firm or company admitted to the Approved Supplier Panel"
      ],
      [
        "Client",
        "An SMB customer introduced to a Supplier through the SMB platform"
      ],
      [
        "Platform",
        "The SMB procurement and compliance portal at startmybusiness.com"
      ],
      [
        "Confidential Information",
        "Information defined in Section 3"
      ],
      [
        "Personal Data",
        "As defined in the UK GDPR and Data Protection Act 2018"
      ],
      [
        "Code",
        "This Supplier Code of Conduct, as amended from time to time"
      ],
      [
        "SMB",
        "StartMyBusiness.com Limited, its subsidiaries and successors"
      ],
      [
        "Engagement",
        "Any job, procurement, quote or service delivery arranged through the Platform"
      ]
    ]
  },
  {
    "t": "p",
    "title": "Scope.",
    "text": "This Code applies to every Supplier, its directors, employees, contractors, agents and sub-suppliers involved in any Engagement. Admission to the Approved Supplier Panel constitutes binding acceptance of this Code. The Code supplements but does not replace the specific terms of any service agreement or purchase order between SMB, the Supplier and the Client. Where there is a conflict, the specific agreement prevails except where this Code imposes a stricter obligation."
  },
  {
    "t": "p",
    "title": "Version.",
    "text": "Version 1.0, effective 1 December 2026. SMB may update this Code at any time. Suppliers will be notified at least 30 days before a material amendment takes effect. Continued participation on the Panel after that date constitutes acceptance of the revised Code."
  },
  {
    "t": "h",
    "text": "1. Legal and Regulatory Compliance"
  },
  {
    "t": "p",
    "text": "Every Supplier must comply at all times with all applicable laws, statutes, regulations, codes and professional rules in the United Kingdom and in every jurisdiction in which it operates. Compliance is a minimum floor, not a ceiling. The following obligations apply without exception."
  },
  {
    "t": "p",
    "title": "1.1 Business registration and licensing.",
    "text": "Suppliers must maintain valid business registration (Companies House or equivalent), all required trading licences, professional licences, and regulatory authorisations relevant to the services they supply. Suppliers must promptly notify SMB of any change to their registration status, regulatory authorisation or licences."
  },
  {
    "t": "p",
    "title": "1.2 Tax compliance.",
    "text": "Suppliers must comply fully with all UK tax obligations including corporation tax, VAT, PAYE, National Insurance and Making Tax Digital requirements. Suppliers must not engage in tax avoidance arrangements that HMRC has successfully challenged or that exploit loopholes in a manner contrary to the evident intention of Parliament. Suppliers confirm they maintain a transparent relationship with HMRC in accordance with the CBI Supplier Code of Conduct principles."
  },
  {
    "t": "p",
    "title": "1.3 Employment law.",
    "text": "Suppliers must comply with the Employment Rights Act 1996, the Working Time Regulations 1998, the National Minimum Wage Act 1998, the Equality Act 2010 and all associated regulations. Suppliers must correctly classify their workers and subcontractors for employment and IR35 purposes."
  },
  {
    "t": "p",
    "title": "1.4 Health and safety.",
    "text": "Suppliers must comply with the Health and Safety at Work etc. Act 1974 and all associated regulations relevant to their service category, including the Management of Health and Safety at Work Regulations 1999."
  },
  {
    "t": "p",
    "title": "1.5 Equality and non-discrimination.",
    "text": "Suppliers must comply with the Equality Act 2010 and must not discriminate against any person on the basis of age, disability, gender reassignment, marriage or civil partnership, pregnancy or maternity, race, religion or belief, sex or sexual orientation."
  },
  {
    "t": "p",
    "title": "1.6 Sanctions compliance.",
    "text": "Suppliers must comply with all applicable sanctions regimes administered by HM Treasury's Office of Financial Sanctions Implementation (OFSI), the United Nations Security Council and any other applicable authority. Suppliers must not engage in any transaction with or for the benefit of a sanctioned person or entity."
  },
  {
    "t": "p",
    "title": "1.7 Sector-specific regulation.",
    "text": "Suppliers providing regulated services must hold and maintain the specific authorisations listed below, and must immediately notify SMB if any authorisation is suspended, revoked or subject to investigation:"
  },
  {
    "t": "table",
    "head": [
      "Service category",
      "Required regulatory body or authorisation"
    ],
    "rows": [
      [
        "Legal services",
        "Solicitors Regulation Authority (SRA) or Bar Standards Board (BSB)"
      ],
      [
        "Accounting and tax",
        "ICAEW, ACCA or CIMA membership in good standing"
      ],
      [
        "Payroll",
        "CIPP membership (recommended); HMRC Payroll Agent authorisation"
      ],
      [
        "Insurance broking",
        "FCA authorisation as an insurance intermediary"
      ],
      [
        "Investment / SEIS / EIS",
        "FCA authorisation (where activities constitute regulated investment advice)"
      ],
      [
        "Trade mark registration",
        "IPReg, CIPA or CITMA registration"
      ],
      [
        "IT and cybersecurity",
        "Cyber Essentials certification (minimum)"
      ],
      [
        "Company formation",
        "Companies House Authorised Corporate Service Provider (ACSP) status"
      ]
    ]
  },
  {
    "t": "p",
    "title": "1.8 Procurement Act 2023 and public contract obligations.",
    "text": "Where an Engagement involves services ultimately delivered to a public body or supported by public funding, Suppliers must comply with the Procurement Act 2023, the Public Contracts Regulations 2015 (where still applicable), and any associated Procurement Policy Notes issued by the Cabinet Office, including PPN 02/23 on modern slavery and PPN 04/21 on conflicts of interest."
  },
  {
    "t": "h",
    "text": "2. Data Protection and Privacy"
  },
  {
    "t": "p",
    "text": "Suppliers acknowledge that they will process Personal Data of SMB Clients and their customers in the course of providing services. The UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018 (DPA 2018) apply in full. The obligations in this section are aligned with the DHSC Supplier Code of Conduct (October 2023), the Bank of England Supplier Code of Practice, and the European Cloud Code of Conduct to which ServiceNow adheres."
  },
  {
    "t": "p",
    "title": "2.1 Lawful basis and purpose limitation.",
    "text": "Suppliers must process Personal Data only on a valid lawful basis and strictly for the purpose for which it was shared. Suppliers must not use Personal Data accessed through an Engagement for their own commercial purposes, for direct marketing, or to solicit Clients outside the Platform."
  },
  {
    "t": "p",
    "title": "2.2 Data Processing Agreement.",
    "text": "Before processing any Personal Data on behalf of a Client, the Supplier must execute a Data Processing Agreement (DPA) that complies with Article 28 of the UK GDPR. SMB's standard DPA template is available on the Portal. Suppliers must not use alternative DPA templates without SMB's prior written approval."
  },
  {
    "t": "p",
    "title": "2.3 ICO registration.",
    "text": "Suppliers who process Personal Data must maintain current registration with the Information Commissioner's Office (ICO) and provide their ICO registration number to SMB on application and upon each renewal."
  },
  {
    "t": "p",
    "title": "2.4 Data security.",
    "text": "Suppliers must implement appropriate technical and organisational measures (TOMs) to protect Personal Data against unauthorised access, loss, destruction or disclosure. At minimum, TOMs must include: encryption of Personal Data in transit and at rest; access controls and least-privilege principles; regular staff training on data protection; and documented data processing records (Article 30 records)."
  },
  {
    "t": "p",
    "title": "2.5 Data breach notification.",
    "text": "Suppliers must notify SMB within 24 hours of becoming aware of an actual or suspected Personal Data breach affecting any Client data. Notification must include the nature of the breach, categories and approximate number of data subjects and records affected, likely consequences, and measures taken or proposed. Suppliers must cooperate fully with any investigation and with any mandatory notification to the ICO."
  },
  {
    "t": "p",
    "title": "2.6 Subject access and rights.",
    "text": "Suppliers must maintain processes to assist SMB and Clients in responding to data subject rights requests (access, rectification, erasure, restriction, portability and objection) within the statutory timescales under the UK GDPR."
  },
  {
    "t": "p",
    "title": "2.7 Retention and deletion.",
    "text": "Suppliers must retain Personal Data only for as long as is necessary for the stated purpose or as required by law, and must securely delete or return all Personal Data on termination of an Engagement or on request by SMB or the Client, whichever is earlier."
  },
  {
    "t": "p",
    "title": "2.8 International transfers.",
    "text": "Suppliers must not transfer Personal Data outside the UK or EEA without first ensuring an adequate safeguard is in place (UK adequacy decision, UK International Data Transfer Agreement, or Binding Corporate Rules). Suppliers must disclose all sub-processors and cross-border transfers to SMB in advance."
  },
  {
    "t": "p",
    "title": "2.9 GDPR policy.",
    "text": "Suppliers must maintain and upload to the SMB Compliance Portal a current written GDPR / Data Protection Policy. The policy must be reviewed and updated at least annually and must be made available to Clients on request."
  },
  {
    "t": "p",
    "title": "2.10 Privacy by design.",
    "text": "When developing or configuring any technology-based deliverable for a Client, Suppliers must apply privacy by design and by default principles in accordance with Article 25 of the UK GDPR."
  },
  {
    "t": "h",
    "text": "3. Confidentiality"
  },
  {
    "t": "p",
    "text": "This section is informed by the HM Government Supplier Code of Conduct 2.10 (Confidentiality), the ServiceNow General Master Terms and Conditions (clause 1.3), and the Lloyd's of London Supplier Code of Conduct 2025."
  },
  {
    "t": "p",
    "title": "3.1 Definition of Confidential Information.",
    "text": "\"Confidential Information\" means any information, whether oral, written, electronic or otherwise, disclosed by SMB, by any Client, or generated in the course of an Engagement, that is designated as confidential or that by its nature or the circumstances of its disclosure ought reasonably to be treated as confidential. Confidential Information includes, without limitation: Client identities, contact details and business requirements; SMB's pricing, supplier rates, platform algorithms and commercial terms; Client financial data, strategic plans and unpublished intellectual property; scope documents, audit reports and health-check findings produced through the Platform; and the existence and terms of any Engagement."
  },
  {
    "t": "p",
    "title": "3.2 Confidentiality obligations.",
    "text": "Each Supplier undertakes to:"
  },
  {
    "t": "list",
    "items": [
      "Hold all Confidential Information in strict confidence.",
      "Use Confidential Information solely for the purpose of performing the relevant Engagement.",
      "Not disclose Confidential Information to any third party without the prior written consent of SMB and the relevant Client.",
      "Disclose Confidential Information internally only to those employees, contractors or sub-suppliers who have a genuine need to know and are bound by equivalent confidentiality obligations.",
      "Apply at least the same degree of care to protect Confidential Information as the Supplier applies to its own most sensitive proprietary information, and in any event no less than reasonable care."
    ]
  },
  {
    "t": "p",
    "title": "3.3 Permitted disclosures.",
    "text": "Confidentiality obligations do not apply to information that: (a) is or becomes publicly known through no act or omission of the Supplier; (b) the Supplier can demonstrate was in its lawful possession before disclosure and was not subject to any confidentiality obligation; (c) the Supplier receives lawfully from a third party without restriction; or (d) must be disclosed by law, court order or regulatory requirement, provided the Supplier gives SMB the maximum permitted prior written notice and cooperates with any application to limit the scope of disclosure."
  },
  {
    "t": "p",
    "title": "3.4 Return and destruction.",
    "text": "On termination of an Engagement or on request by SMB, the Supplier must promptly return or securely destroy all Confidential Information (including copies in any medium) and certify in writing that it has done so, except to the extent retention is required by law."
  },
  {
    "t": "p",
    "title": "3.5 Duration.",
    "text": "Confidentiality obligations continue for five years following the end of the relevant Engagement, except for trade secrets and Personal Data which are protected indefinitely or until the information lawfully enters the public domain."
  },
  {
    "t": "h",
    "text": "4. Non-Circumvention"
  },
  {
    "t": "p",
    "text": "This section protects SMB's commercial interest as the marketplace that introduces Suppliers to Clients. It reflects standard non-circumvention principles applied across managed procurement platforms."
  },
  {
    "t": "p",
    "title": "4.1 Core obligation.",
    "text": "A Supplier must not, directly or indirectly, circumvent SMB by:"
  },
  {
    "t": "list",
    "items": [
      "Contacting, soliciting, or accepting approaches from a Client introduced through the Platform other than through the Platform, without SMB's prior written consent.",
      "Offering, negotiating or entering into any commercial arrangement with a Client for services of a type covered by the SMB marketplace, outside the Platform.",
      "Inducing a Client to terminate an Engagement and re-engage the Supplier directly.",
      "Facilitating or encouraging any third party to do any of the foregoing."
    ]
  },
  {
    "t": "p",
    "title": "4.2 Scope and duration.",
    "text": "The non-circumvention obligations apply from the date of a Supplier's admission to the Approved Supplier Panel and continue for 24 months after the later of: (a) the last Engagement completed between the Supplier and the relevant Client through the Platform; or (b) the Supplier's removal from the Approved Supplier Panel."
  },
  {
    "t": "p",
    "title": "4.3 Pre-existing relationships.",
    "text": "A Supplier is not in breach of clause 4.1 if it can demonstrate by contemporaneous written evidence that a commercial relationship with the relevant Client existed before the Client first appeared on the Platform as an SMB customer. The Supplier must disclose any such pre-existing relationship to SMB in writing within 10 business days of becoming aware that the Client is an SMB customer."
  },
  {
    "t": "p",
    "title": "4.4 Permitted referrals.",
    "text": "Nothing in this section prevents a Supplier from: (a) responding to an unsolicited approach by a Client for services expressly outside the SMB marketplace scope, provided the Supplier notifies SMB in advance; or (b) acting on a written waiver granted by SMB on a case-by-case basis."
  },
  {
    "t": "p",
    "title": "4.5 Consequences of circumvention.",
    "text": "A Supplier that circumvents SMB in breach of this section is liable to pay SMB a circumvention fee equal to 15% of the gross value of all services provided to the Client outside the Platform during the circumvention period, without prejudice to any other remedy available to SMB in law or equity. SMB reserves the right to remove the Supplier from the Approved Supplier Panel with immediate effect and to pursue full damages."
  },
  {
    "t": "p",
    "title": "4.6 Notification obligation.",
    "text": "If a Client approaches a Supplier directly with a proposal to bypass the Platform, the Supplier must inform SMB in writing within 5 business days of that approach."
  },
  {
    "t": "h",
    "text": "5. Anti-Bribery, Corruption and Financial Crime"
  },
  {
    "t": "p",
    "text": "This section reflects the Bribery Act 2010, the HM Government Supplier Code of Conduct 3.2 (Counter Fraud and Corruption), the Lloyd's of London Supplier Code of Conduct 2025, the Economic Crime and Corporate Transparency Act 2023, and the CBI Code of Conduct for Suppliers."
  },
  {
    "t": "p",
    "title": "5.1 Zero tolerance.",
    "text": "SMB operates a zero-tolerance policy on bribery, corruption, fraud, money laundering, tax evasion and market abuse. Suppliers must comply with the Bribery Act 2010, the Proceeds of Crime Act 2002, the Money Laundering, Terrorist Financing and Transfer of Funds (Information on the Payer) Regulations 2017, and all applicable anti-money laundering legislation."
  },
  {
    "t": "p",
    "title": "5.2 Adequate procedures.",
    "text": "Suppliers must maintain adequate procedures to prevent bribery and corruption within their organisation and supply chain, as required by section 7 of the Bribery Act 2010. These procedures must include: a written anti-bribery policy; risk assessment; due diligence on sub-suppliers and agents; training for relevant staff; and monitoring and review mechanisms."
  },
  {
    "t": "p",
    "title": "5.3 Gifts and hospitality.",
    "text": "Suppliers must not offer, give, receive or accept any gift, entertainment, payment, loan, commission or other advantage to or from any SMB employee, Client, public official or other person that could influence, or be perceived to influence, any business decision. Reasonable and proportionate hospitality of a nominal value consistent with the Supplier's own published policy is permitted, provided it is recorded and transparent."
  },
  {
    "t": "p",
    "title": "5.4 Conflicts of interest in procurement.",
    "text": "Suppliers must not engage in bid rigging, price fixing, market allocation or any other conduct prohibited by competition law, including the Competition Act 1998 and Article 101 TFEU where applicable. Any approaches from competitors to coordinate bids or pricing must be reported to SMB immediately."
  },
  {
    "t": "p",
    "title": "5.5 Failure to prevent fraud.",
    "text": "Suppliers acknowledge the offence of failure to prevent fraud under the Economic Crime and Corporate Transparency Act 2023 and must maintain reasonable prevention procedures proportionate to their size and risk profile."
  },
  {
    "t": "p",
    "title": "5.6 Tax evasion.",
    "text": "Suppliers must not facilitate tax evasion by any Client, employee or other third party and must maintain reasonable prevention procedures in accordance with the Criminal Finances Act 2017."
  },
  {
    "t": "p",
    "title": "5.7 Reporting.",
    "text": "Suppliers must report any suspected or actual instance of bribery, corruption, fraud, money laundering or tax evasion to SMB's compliance team at compliance@startmybusiness.com within 24 hours of becoming aware. Where legally required, Suppliers must also report to the National Crime Agency."
  },
  {
    "t": "h",
    "text": "6. Modern Slavery and Human Rights"
  },
  {
    "t": "p",
    "text": "This section reflects the Modern Slavery Act 2015, the HM Government Supplier Code of Conduct 1.5, PPN 02/23 (Tackling Modern Slavery in Government Supply Chains), and the Lloyd's of London Supplier Code of Conduct 2025."
  },
  {
    "t": "p",
    "title": "6.1 Modern slavery commitment.",
    "text": "Suppliers must comply with the Modern Slavery Act 2015 and must not engage in, facilitate, or benefit from any form of slavery, forced or compulsory labour, human trafficking, servitude, or child labour in their business or supply chain."
  },
  {
    "t": "p",
    "title": "6.2 Due diligence.",
    "text": "Suppliers must conduct and document reasonable due diligence to assess and mitigate the risk of modern slavery in their own operations and supply chains. Due diligence must be proportionate to the size and risk profile of the Supplier and must include annual risk assessment, supplier questionnaires or audits for higher-risk relationships, and staff training."
  },
  {
    "t": "p",
    "title": "6.3 Modern Slavery Statement.",
    "text": "Suppliers with an annual turnover exceeding £36 million must publish an annual Modern Slavery Statement in compliance with section 54 of the Modern Slavery Act 2015 and provide a copy to SMB on request. Suppliers below this threshold are encouraged to publish a voluntary statement."
  },
  {
    "t": "p",
    "title": "6.4 Supply chain flow-down.",
    "text": "Suppliers must include appropriate anti-slavery and anti-trafficking provisions in their contracts with sub-suppliers and subcontractors, and must require their sub-suppliers to do the same."
  },
  {
    "t": "p",
    "title": "6.5 Human rights.",
    "text": "Suppliers must respect internationally recognised human rights, including those set out in the UN Guiding Principles on Business and Human Rights, the International Labour Organization's core labour standards, and the Universal Declaration of Human Rights. This includes providing fair wages, reasonable working hours, safe working conditions and freedom of association."
  },
  {
    "t": "p",
    "title": "6.6 Reporting.",
    "text": "Suppliers must report any suspected or actual instance of modern slavery to SMB within 24 hours and to the Modern Slavery Helpline (0800 0121 700) or the National Crime Agency as appropriate. SMB will not penalise a Supplier for making a good-faith report."
  },
  {
    "t": "h",
    "text": "7. Professional Standards, Insurance and Accreditation"
  },
  {
    "t": "p",
    "text": "This section reflects the minimum insurance requirements established by the Crown Commercial Services Dynamic Purchasing System, the Bank of England Supplier Code of Practice, and the SMB Approved Supplier Panel compliance framework."
  },
  {
    "t": "p",
    "title": "7.1 Minimum insurance requirements.",
    "text": "Suppliers must hold and maintain the following insurance cover throughout their engagement on the Panel and for a minimum of six years following the completion of any Engagement:"
  },
  {
    "t": "table",
    "head": [
      "Insurance type",
      "Minimum cover",
      "Required for"
    ],
    "rows": [
      [
        "Professional Indemnity (PI)",
        "£1,000,000 per claim (legal, accounting, IT, HR: £2,000,000)",
        "All Suppliers"
      ],
      [
        "Public Liability (PL)",
        "£1,000,000 per claim",
        "All Suppliers providing on-site services"
      ],
      [
        "Employers' Liability (EL)",
        "£5,000,000 per claim",
        "All Suppliers with employees"
      ],
      [
        "Cyber Liability",
        "£1,000,000 per claim",
        "IT, cybersecurity and data-intensive Suppliers"
      ]
    ]
  },
  {
    "t": "p",
    "text": "Higher minimum cover may be specified in individual Engagement documents. Suppliers must not reduce cover below these minimums without SMB's prior written consent."
  },
  {
    "t": "p",
    "title": "7.2 Certificate upload.",
    "text": "Suppliers must upload a valid Certificate of Insurance for each required policy to the SMB Compliance Portal before commencing any Engagement and must upload a renewed certificate at least 14 days before each policy expiry. Each certificate must show the insurer's name, the policy number, the period of cover, the coverage type and limit, and the named insured."
  },
  {
    "t": "p",
    "title": "7.3 Notification of changes.",
    "text": "Suppliers must notify SMB within 48 hours of any cancellation, material change, significant claim or reduction in cover for any required policy."
  },
  {
    "t": "p",
    "title": "7.4 Professional body membership.",
    "text": "Suppliers must maintain current membership in good standing of the relevant professional regulatory body for their service category (see Section 1.7 table). Membership numbers must be uploaded to the Compliance Portal and verified by SMB before the first Engagement in each category."
  },
  {
    "t": "p",
    "title": "7.5 Continuing professional development.",
    "text": "Suppliers must ensure that all personnel delivering services to Clients maintain the CPD obligations required by their professional body and applicable regulatory body."
  },
  {
    "t": "p",
    "title": "7.6 Quality standards.",
    "text": "Suppliers are encouraged to hold relevant quality management certifications (ISO 9001, ISO 27001 for IT services, or equivalent) and must disclose any lapse or withdrawal of such certification within 5 business days."
  },
  {
    "t": "h",
    "text": "8. Information Security and Cybersecurity"
  },
  {
    "t": "p",
    "text": "This section reflects NCSC guidance, the HM Government Supplier Code of Conduct 2.8 (Cyber Security), Cyber Essentials requirements, and the ServiceNow Data Security Guide, which references ISO 27001 alignment."
  },
  {
    "t": "p",
    "title": "8.1 Minimum security baseline.",
    "text": "All Suppliers accessing or handling SMB data, Client data or any system connected to the Platform must meet the Cyber Essentials standard as a minimum. Suppliers providing IT services, cybersecurity services, or processing sensitive Client data must hold Cyber Essentials Plus certification."
  },
  {
    "t": "p",
    "title": "8.2 Security controls.",
    "text": "Suppliers must implement and maintain appropriate controls including: firewalls and boundary defences; secure configuration of devices and software; user access controls and multi-factor authentication; malware protection; and patch management ensuring critical security updates are applied within 14 days of release."
  },
  {
    "t": "p",
    "title": "8.3 Data handling on systems.",
    "text": "Suppliers must not store SMB or Client data on personal devices or on systems that do not meet the security requirements of this Code. Suppliers must encrypt all data in transit using TLS 1.2 or higher and must encrypt sensitive data at rest."
  },
  {
    "t": "p",
    "title": "8.4 Incident response.",
    "text": "Suppliers must maintain a documented cybersecurity incident response plan. In the event of a cybersecurity incident affecting or potentially affecting SMB or Client systems or data, the Supplier must: notify SMB within 24 hours of detection; notify the National Cyber Security Centre (NCSC) in accordance with its guidance; cooperate fully with any investigation; and provide a written post-incident report within 10 business days."
  },
  {
    "t": "p",
    "title": "8.5 Penetration testing and vulnerability management.",
    "text": "Suppliers providing technology services or software to Clients must conduct penetration testing at least annually using a qualified tester (CHECK, CREST or equivalent), provide summary results to SMB on request, and remediate critical and high vulnerabilities within 30 days."
  },
  {
    "t": "p",
    "title": "8.6 Access to SMB systems.",
    "text": "Suppliers granted access to any SMB system or the Platform's supplier portal must: use only SMB-approved authentication methods; not share access credentials; log out after each session; and report any unauthorised access attempt immediately."
  },
  {
    "t": "p",
    "title": "8.7 Supplier self-assessment.",
    "text": "Suppliers must complete the SMB annual cybersecurity self-assessment questionnaire (aligned to the NCSC Cyber Assessment Framework) and upload the completed form to the Compliance Portal within 30 days of each request."
  },
  {
    "t": "h",
    "text": "9. Ethics, Conflicts of Interest and Conduct"
  },
  {
    "t": "p",
    "title": "9.1 Standards of conduct.",
    "text": "Suppliers must uphold the highest standards of ethical and professional behaviour in all dealings with SMB, Clients, sub-suppliers, and members of the public. SMB adopts the Committee on Standards in Public Life's Seven Principles of Public Life (selflessness, integrity, objectivity, accountability, openness, honesty and leadership) as its benchmark for ethical conduct, in line with the HM Government Supplier Code of Conduct 3.1."
  },
  {
    "t": "p",
    "title": "9.2 Conflicts of interest.",
    "text": "Suppliers must identify and disclose to SMB any actual, potential or perceived conflict of interest before accepting an Engagement and promptly if one arises during an Engagement. A conflict of interest includes: a financial or personal interest in a competing supplier or in a Client; a prior or concurrent relationship with a Client that might influence the Supplier's advice or scope; and positions on boards or advisory committees that create competing loyalties. SMB will determine in writing whether a disclosed conflict prevents or restricts the Engagement."
  },
  {
    "t": "p",
    "title": "9.3 Independent advice.",
    "text": "When a Supplier's scope includes advising a Client on purchasing decisions, the Supplier must not recommend goods or services from which the Supplier receives undisclosed commission, referral fees or other remuneration."
  },
  {
    "t": "p",
    "title": "9.4 Fair dealing with Clients.",
    "text": "Suppliers must deal with Clients honestly and transparently, provide accurate estimates and timelines, promptly disclose any factor likely to affect scope, cost or delivery, and not exploit any information asymmetry or the Client's lack of expertise."
  },
  {
    "t": "p",
    "title": "9.5 Respect and dignity.",
    "text": "Suppliers and their personnel must treat all SMB staff, Clients, and other Suppliers with respect and dignity. Bullying, harassment, discrimination or intimidation in any form is a ground for immediate removal from the Approved Supplier Panel."
  },
  {
    "t": "h",
    "text": "10. Supplier KPI Framework: Automated Measurement and Monitoring"
  },
  {
    "t": "p",
    "text": "Performance management on the SMB platform is self-regulating. Every KPI is measured objectively from data recorded automatically at defined points in the job lifecycle — no staff assessment required. Customer satisfaction scores supplement the objective data and are entered manually by the client at sign-off. The platform calculates and publishes all four scores automatically and raises an alert when any falls below threshold."
  },
  {
    "t": "p",
    "title": "10.1 KPI 1 — Time (objective).",
    "text": "Time is measured as two separate rates, equally weighted:"
  },
  {
    "t": "list",
    "items": [
      "Quote timeliness rate: the percentage of RFQs where the Supplier submitted a quote by the platform-set deadline. Each missed or late quote is recorded automatically at the deadline timestamp.",
      "Job delivery rate: the percentage of jobs completed on or before the adjusted finish date. The finish date is the original agreed date, updated only by client-authorised change controls (clause 10.5). Delays from client-authorised changes that extend the finish date do not count against the Supplier. Delays from Supplier error do."
    ]
  },
  {
    "t": "p",
    "text": "Time KPI score = (quote timeliness rate + job delivery rate) ÷ 2."
  },
  {
    "t": "p",
    "title": "10.2 KPI 2 — Cost (objective).",
    "text": "A job is on-budget if the amount invoiced equals the original agreed price plus only the amounts covered by client-authorised change controls. Supplier overruns, unapproved additional charges, or unilateral price increases are cost failures. Cost KPI score = on-budget jobs ÷ total completed jobs, as a percentage."
  },
  {
    "t": "p",
    "title": "10.3 KPI 3 — Quality (objective).",
    "text": "Quality is measured by rework events per job. A rework event is logged when: (a) a client raises a change because a deliverable does not meet the agreed acceptance criteria; (b) a Supplier corrects an error not attributed to a client-initiated scope change; or (c) a milestone is returned because the deliverable is incomplete or incorrect. Client-initiated scope changes are recorded separately and do not reduce the Quality score. Quality rate = jobs with zero rework events ÷ total completed jobs."
  },
  {
    "t": "p",
    "title": "10.4 KPI 4 — Customer satisfaction (manual).",
    "text": "On completion of each job the platform sends the client a structured rating prompt. The client rates the three preceding KPIs separately on a 1–5 scale: time delivery satisfaction, cost transparency and predictability, and quality of the work product. Satisfaction score = mean of these three ratings. Non-response within 10 business days defaults to the Supplier's current rolling average to avoid penalising the Supplier for client inactivity."
  },
  {
    "t": "p",
    "title": "10.5 Change control and baseline adjustment.",
    "text": "When a change is requested the platform records whether it was initiated by the Supplier (rework or error) or the client (new requirement). Client-authorised change controls update the agreed price and finish date as the new baselines for Time and Cost KPIs. Supplier-initiated corrections do not update the baseline; they count as rework events (Quality KPI) and cost overruns (Cost KPI) unless separately authorised by the client in writing through the platform. Disputed classifications may be escalated to SMB staff for review."
  },
  {
    "t": "p",
    "title": "10.6 Automated data collection.",
    "text": "The platform records KPI-relevant data automatically at the following events:"
  },
  {
    "t": "table",
    "head": [
      "Event",
      "Data recorded",
      "KPI affected"
    ],
    "rows": [
      [
        "Quote submitted",
        "Timestamp vs deadline",
        "Time — quote rate"
      ],
      [
        "Job awarded",
        "Agreed price, start date, finish date, deliverables",
        "Cost and Time baselines"
      ],
      [
        "Change control approved by client",
        "Updated price and/or finish date",
        "Cost and Time baselines updated"
      ],
      [
        "Rework event logged",
        "Type (Supplier error / client change), date, milestone",
        "Quality"
      ],
      [
        "Job marked complete",
        "Actual date vs adjusted finish date",
        "Time — delivery rate"
      ],
      [
        "Invoice received",
        "Amount vs agreed price + authorised changes",
        "Cost"
      ],
      [
        "Client rating submitted",
        "Three scores (1–5)",
        "Satisfaction"
      ]
    ]
  },
  {
    "t": "p",
    "title": "10.7 KPI thresholds and automatic actions.",
    "text": "SMB may update these thresholds on 30 days' notice."
  },
  {
    "t": "table",
    "head": [
      "KPI",
      "Minimum threshold",
      "Automatic action if below"
    ],
    "rows": [
      [
        "Time (combined quote + delivery)",
        "90%",
        "Alert; review required after 2 consecutive months"
      ],
      [
        "Cost (on-budget rate)",
        "95%",
        "Alert; written remediation plan required"
      ],
      [
        "Quality (zero-rework rate)",
        "80%",
        "Alert; root-cause analysis required within 10 days"
      ],
      [
        "Customer satisfaction (mean)",
        "4.0 / 5.0",
        "Alert; review meeting required"
      ]
    ]
  },
  {
    "t": "p",
    "title": "10.8 KPI scoring and display.",
    "text": "Each KPI is calculated as a rolling average over the preceding 12 months of completed jobs. All four scores are displayed on the SMB Supplier Compliance Portal for SMB staff. Clients see the Supplier's composite score when selecting Suppliers. Individual KPI scores are shared with clients on request. Suppliers can view their own full KPI breakdown at any time through the Portal."
  },
  {
    "t": "p",
    "title": "10.9 Formal review and remediation.",
    "text": "A Supplier whose rolling score falls below threshold in any KPI for two consecutive calendar months is placed into formal review. During a formal review: (a) the Supplier may not receive new Engagements until the review concludes; (b) the Supplier must submit a written remediation plan within 10 business days; (c) SMB assesses the plan and, if accepted, sets a 60-day improvement period; and (d) failure to meet remediation targets within that period is a ground for removal under Section 14."
  },
  {
    "t": "p",
    "title": "10.10 Complaint handling.",
    "text": "Suppliers must maintain a written complaints procedure and respond to any client complaint within 5 business days. Complaints upheld by SMB's mediation process are recorded as rework events and affect the Quality and Satisfaction KPIs. Complaints unresolved within 20 business days must be escalated to SMB for mediation."
  },
  {
    "t": "p",
    "title": "10.11 Business continuity.",
    "text": "Suppliers providing critical or time-sensitive services must maintain a documented business continuity plan. Failure to maintain continuity during an active Engagement is treated as a rework event for Quality KPI purposes."
  },
  {
    "t": "p",
    "title": "10.12 Prompt payment.",
    "text": "Suppliers must pay their own sub-suppliers within 30 days of invoice and must comply with the Prompt Payment Code on all Engagements."
  },
  {
    "t": "p",
    "text": "The diagram below shows when and how KPI data is collected across the six phases of a job. The swimlanes show which actions fall to the Supplier (shaded left), the Platform automatically (white centre), and the Client (shaded right). Each coloured annotation box marks a KPI measurement point."
  },
  {
    "t": "h",
    "text": "11. Supply Chain and Subcontracting"
  },
  {
    "t": "p",
    "title": "11.1 Approval of subcontractors.",
    "text": "Suppliers must not subcontract any material part of an Engagement without SMB's prior written consent. Requests must include the proposed subcontractor's identity, the scope to be subcontracted, and evidence of the subcontractor's compliance with this Code."
  },
  {
    "t": "p",
    "title": "11.2 Flow-down obligations.",
    "text": "Where subcontracting is approved, Suppliers must include in their subcontracts obligations equivalent to those in Sections 2 (Data Protection), 3 (Confidentiality), 5 (Anti-Bribery), 6 (Modern Slavery), 7 (Insurance) and 8 (Cybersecurity) of this Code. Suppliers remain fully liable to SMB and the Client for the acts and omissions of their subcontractors."
  },
  {
    "t": "p",
    "title": "11.3 Supply chain due diligence.",
    "text": "Suppliers must conduct reasonable due diligence on significant sub-suppliers and disclose any material risks identified, including financial instability, compliance concerns or regulatory investigation."
  },
  {
    "t": "p",
    "title": "11.4 SME commitment.",
    "text": "In line with the HM Government Supplier Code of Conduct 3.4, Suppliers must not create unreasonable barriers to the participation of small and medium-sized enterprises in their supply chains. Where SMEs are qualified to deliver elements of an Engagement, Suppliers must give them fair opportunity to tender."
  },
  {
    "t": "p",
    "title": "11.5 IP ownership in sub-supplied deliverables.",
    "text": "Suppliers must ensure that all intellectual property rights in deliverables created by subcontractors for a Client are either owned by or licensed to the Client, and that sub-suppliers execute appropriate IP assignment agreements before commencing work."
  },
  {
    "t": "h",
    "text": "12. Whistleblowing, Reporting and Audit Rights"
  },
  {
    "t": "p",
    "title": "12.1 Whistleblowing policy.",
    "text": "Suppliers must maintain a whistleblowing policy that allows their employees to report concerns anonymously and without fear of detriment, in accordance with the Public Interest Disclosure Act 1998 and PPN 04/21. The policy must be accessible to all staff and reviewed annually."
  },
  {
    "t": "p",
    "title": "12.2 Duty to report to SMB.",
    "text": "Suppliers must promptly notify SMB of any matter that could constitute a breach of this Code, any regulatory investigation or enforcement action affecting the Supplier, any material change to the Supplier's financial position that could affect its ability to deliver Engagements, and any event that could damage the reputation of SMB or a Client."
  },
  {
    "t": "p",
    "title": "12.3 Audit rights.",
    "text": "SMB reserves the right to audit a Supplier's compliance with this Code on reasonable notice (minimum 10 business days, except where urgent). Suppliers must provide full access to relevant records, systems and personnel. SMB may engage an independent auditor for this purpose. Audit costs are borne by SMB unless the audit reveals a material breach, in which case costs may be recovered from the Supplier."
  },
  {
    "t": "p",
    "title": "12.4 Record retention.",
    "text": "Suppliers must maintain records sufficient to demonstrate compliance with this Code for a minimum of six years following the end of each Engagement. Records must be produced to SMB on request within 10 business days."
  },
  {
    "t": "p",
    "title": "12.5 Annual self-declaration.",
    "text": "Suppliers must complete and submit SMB's annual compliance self-declaration form by the date notified each year. Failure to submit within 30 days of the deadline may result in suspension from the Approved Supplier Panel."
  },
  {
    "t": "h",
    "text": "13. Sustainability and ESG"
  },
  {
    "t": "p",
    "text": "This section reflects the HM Government Supplier Code of Conduct 2.9 (Sustainable Procurement), the Government Buying Standards, and the Greening Government Commitments."
  },
  {
    "t": "p",
    "title": "13.1 Environmental compliance.",
    "text": "Suppliers must comply with all applicable environmental laws, including the Environment Act 2021, the Climate Change Act 2008 and associated regulations. Suppliers must not engage in practices that cause or risk causing unnecessary environmental harm."
  },
  {
    "t": "p",
    "title": "13.2 Carbon and net zero.",
    "text": "Suppliers are encouraged to measure, report and reduce their greenhouse gas emissions. SMB's target is to achieve net zero scope 3 supplier emissions by 2040. Suppliers with annual revenues exceeding £5 million are encouraged to set science-based emission reduction targets aligned to the Science Based Targets initiative (SBTi)."
  },
  {
    "t": "p",
    "title": "13.3 Social value.",
    "text": "Suppliers must consider and, where practicable, contribute to social value outcomes in the delivery of Engagements, including local employment, skills development and supply chain diversity, in line with the Social Value Act 2012."
  },
  {
    "t": "p",
    "title": "13.4 Living wage.",
    "text": "Suppliers are encouraged to pay at least the Real Living Wage (as set by the Living Wage Foundation) to all workers and to require the same of their sub-suppliers."
  },
  {
    "t": "p",
    "title": "13.5 Diversity and inclusion.",
    "text": "Suppliers must actively promote diversity and inclusion within their organisation and must not discriminate in recruitment, development or promotion. Suppliers with more than 250 employees must comply with gender pay gap reporting requirements under the Equality Act 2010 (Gender Pay Gap Information) Regulations 2017."
  },
  {
    "t": "h",
    "text": "14. Breach and Enforcement"
  },
  {
    "t": "p",
    "title": "14.1 Suspension.",
    "text": "SMB may suspend a Supplier from receiving new Engagements immediately and without notice where SMB reasonably believes the Supplier: has committed a material breach of this Code; poses a risk to a Client; is under regulatory investigation; has failed to maintain required insurance or accreditation; or has refused a reasonable audit request."
  },
  {
    "t": "p",
    "title": "14.2 Removal.",
    "text": "SMB may remove a Supplier from the Approved Supplier Panel following a material or repeated breach of this Code. Before removal for cause, SMB will (unless suspension in clause 14.1 applies) give the Supplier written notice of the alleged breach and 10 business days to respond. SMB's decision after considering the response is final, subject to clause 14.4."
  },
  {
    "t": "p",
    "title": "14.3 Consequences of removal.",
    "text": "On removal: all active Engagements will be transitioned to an alternative Supplier (the removed Supplier must cooperate fully with transition); the Supplier's Portal access will be revoked; and ongoing obligations under Sections 3, 4, 5 and 8 continue as expressly stated."
  },
  {
    "t": "p",
    "title": "14.4 Dispute resolution.",
    "text": "Disputes arising from a removal decision must be referred in writing to the SMB Head of Procurement within 10 business days of the removal notice. SMB will provide a written reasoned decision within 20 business days. If the Supplier considers that decision to be unlawful, it may seek resolution through the courts of England and Wales, which have exclusive jurisdiction."
  },
  {
    "t": "p",
    "title": "14.5 Governing law.",
    "text": "This Code and all obligations arising from it are governed by and construed in accordance with the law of England and Wales."
  },
  {
    "t": "h",
    "text": "15. Acceptance, Signatures and Version Control"
  },
  {
    "t": "p",
    "text": "Suppliers acknowledge that admission to the SMB Approved Supplier Panel and submission of a quote or scope of services through the Platform constitutes binding acceptance of this Code as it stands at the date of acceptance."
  },
  {
    "t": "p",
    "title": "Version history:",
    "text": ""
  },
  {
    "t": "table",
    "head": [
      "Version",
      "Date",
      "Changes"
    ],
    "rows": [
      [
        "1.0",
        "1 December 2026",
        "Initial version"
      ]
    ]
  },
  {
    "t": "p",
    "title": "Contact for compliance queries:",
    "text": "compliance@startmybusiness.com"
  },
  {
    "t": "p",
    "title": "Sources:",
    "text": "HM Government Supplier Code of Conduct v3 (June 2023, gov.uk); Crown Commercial Services framework schedules; Lloyd's of London Supplier Code of Conduct v1.0 (February 2025); Bank of England Supplier Code of Practice; ServiceNow General Master Terms and Conditions and Human Rights Statement; CBI Code of Conduct for Suppliers; Cyber Essentials requirements (NCSC); DHSC Supplier Code of Conduct (October 2023, gov.uk)."
  }
];
