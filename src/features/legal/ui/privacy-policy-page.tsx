import type { ReactNode } from "react";
import { LegalPageLayout } from "./legal-page-layout";

const CONTACT_EMAIL = "info@supportyourschool.co.za";

function Section({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold text-slate-950">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalPageLayout
      title="Privacy Policy"
      description="This policy explains how Support Your Schools CRM collects, uses, stores, and protects information when you use our customer relationship management and meeting tools."
    >
      <Section title="1. Who we are">
        <p>
          Support Your Schools CRM provides customer relationship management, reporting,
          communication, and meeting-scheduling tools. References to “we”, “us”, and “our” mean the
          operator of Support Your Schools CRM.
        </p>
      </Section>

      <Section title="2. Information we collect">
        <p>
          We process information that you or your organisation enters into the service, including:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            account details such as names, business email addresses, roles, and authentication
            information;
          </li>
          <li>
            CRM records such as leads, contacts, schools, accounts, notes, tasks, quotes, invoices,
            and related activity;
          </li>
          <li>
            meeting details such as titles, times, attendee names and email addresses, provider
            identifiers, and join links; and
          </li>
          <li>technical and security data needed to operate, diagnose, and protect the service.</li>
        </ul>
      </Section>

      <Section title="3. Google integrations and analytics data">
        <p>
          If you connect Google Calendar, we receive your Google account identifier and email
          address, OAuth access and refresh tokens, and permission to manage events on calendars you
          own. We use this access only to create Google Meet calendar events requested by you,
          invite the attendees you select, retrieve the resulting meeting link, and cancel those
          events when requested.
        </p>
        <p>
          If an administrator connects Google Analytics and Google Ads for Lead Intelligence, we
          receive the connected account identifier and email address and read reporting data for
          the GA4 property and Ads customer selected by the administrator. This can include
          aggregated traffic, page, campaign, search-term, location, placement, device,
          conversion, and advertising-cost metrics. Authorised CRM users can view these shared
          workspace reports; only administrators can change the connection or selected sources.
        </p>
        <p>
          We do not use Google user data for advertising, sell it, or access unrelated calendar
          information or modify Google Analytics or Ads data. OAuth tokens are encrypted at rest.
          Disconnecting a Google integration prevents new provider actions and removes its stored
          connection credentials and report cache, subject to limited backup and legal-retention
          requirements.
        </p>
        <p>
          Our use and transfer of information received from Google APIs complies with the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[#d9003a] underline"
          >
            Google API Services User Data Policy
          </a>
          , including its Limited Use requirements.
        </p>
      </Section>

      <Section title="4. Meta Ads reporting data">
        <p>
          If an administrator connects Meta Ads for Lead Intelligence, we receive the connected
          Meta account identifier, an encrypted access token, and read-only reporting data for the
          ad account selected by the administrator. This can include aggregated impressions,
          reach, advertising spend, clicks, paid post engagement, campaign and ad statistics,
          audience demographics, placements, and locations.
        </p>
        <p>
          Authorised CRM users can view these shared workspace reports. Only administrators can
          connect, configure, refresh, or disconnect Meta. We do not create or modify ads, obtain
          individual viewer identities, sell Meta data, or write Meta reporting data into CRM lead
          records. Disconnecting removes the stored connection credentials and cached reports,
          subject to limited backup and legal-retention requirements.
        </p>
      </Section>

      <Section title="5. Zoom and other service providers">
        <p>
          If you connect Zoom, we use the authorised connection to create or cancel meetings at your
          request and to retrieve participant join links. Sensitive host start URLs are not stored
          in CRM meeting records. We may also use hosting, database, email-delivery, security, and
          monitoring providers solely to operate the service under appropriate contractual
          safeguards.
        </p>
      </Section>

      <Section title="6. How we use information">
        <p>
          We use personal information to provide and secure the service, fulfil user-requested
          actions, support users, maintain records, troubleshoot faults, improve reliability, and
          meet legal obligations. We do not sell personal information.
        </p>
      </Section>

      <Section title="7. Sharing and international processing">
        <p>
          Information may be shared with authorised members of your organisation, service providers
          acting on our instructions, or authorities where disclosure is legally required. Some
          providers may process information outside South Africa; where applicable, we use
          reasonable contractual and technical safeguards for those transfers.
        </p>
      </Section>

      <Section title="8. Retention and security">
        <p>
          We retain information for as long as needed to provide the service, meet contractual and
          legal requirements, resolve disputes, and maintain security. We apply access controls,
          encryption for stored provider credentials, and other reasonable administrative and
          technical safeguards. No system can guarantee absolute security.
        </p>
      </Section>

      <Section title="9. Your rights">
        <p>
          Subject to applicable law, including South Africa’s Protection of Personal Information Act
          (POPIA), you may request access to, correction of, or deletion of your personal
          information, object to certain processing, or withdraw consent. Your organisation may be
          the responsible party for CRM information it controls, so some requests may need to be
          directed to your organisation.
        </p>
      </Section>

      <Section title="10. Changes and contact">
        <p>We may update this policy and will publish the revised effective date on this page.</p>
        <p>
          For privacy questions or requests, email{" "}
          <a
            href="mailto:info@supportyourschool.co.za"
            className="font-medium text-[#d9003a] underline"
          >
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </Section>
    </LegalPageLayout>
  );
}
