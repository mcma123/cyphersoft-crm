import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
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

export function TermsOfServicePage() {
  return (
    <LegalPageLayout
      title="Terms of Service"
      description="These terms govern access to and use of Support Your Schools CRM and its connected meeting and communication services."
    >
      <Section title="1. Acceptance and authorised use">
        <p>
          By accessing Support Your Schools CRM, you agree to these terms and confirm that you are
          authorised to act for the organisation whose workspace you use. The service is intended
          for lawful business use by authorised users.
        </p>
      </Section>

      <Section title="2. Accounts and security">
        <p>
          You must provide accurate account information, protect your login credentials, and
          promptly tell us about suspected unauthorised access. You are responsible for activity
          performed through your account unless caused by our failure to apply reasonable security
          measures.
        </p>
      </Section>

      <Section title="3. Acceptable use">
        <p>
          You may not misuse the service, interfere with its operation, attempt unauthorised access,
          upload unlawful or harmful material, infringe others’ rights, or use the service to send
          spam or unlawful communications.
        </p>
      </Section>

      <Section title="4. Customer data">
        <p>
          Your organisation retains its rights in data submitted to the service. You grant us the
          limited right to process that data to provide, secure, maintain, and support the service.
          You are responsible for ensuring that you have a lawful basis to collect and use personal
          information entered into the CRM, including attendee information.
        </p>
      </Section>

      <Section title="5. Connected services">
        <p>
          Google Calendar, Google Meet, Google Analytics, Google Ads, Meta Ads, Zoom, email
          delivery, and other third-party features are
          governed by their providers’ terms and availability. You choose whether to connect them
          and may disconnect them. We are not responsible for a third party’s independent services,
          policy changes, outages, or account restrictions.
        </p>
      </Section>

      <Section title="6. Availability and changes">
        <p>
          We aim to keep the service reliable but do not guarantee uninterrupted or error-free
          operation. We may maintain, improve, suspend, or change features where reasonably
          necessary and will seek to minimise material disruption.
        </p>
      </Section>

      <Section title="7. Intellectual property">
        <p>
          We and our licensors retain rights in the service, software, branding, and documentation.
          These terms grant only a limited, non-exclusive, non-transferable right to use the service
          during your authorised access.
        </p>
      </Section>

      <Section title="8. Suspension and termination">
        <p>
          You may stop using the service at any time. We may suspend or terminate access for
          material breach, security risk, unlawful use, or non-payment under an applicable service
          agreement. Data handling after termination follows the applicable agreement and our{" "}
          <Link to="/privacy-policy" className="font-medium text-[#d9003a] underline">
            Privacy Policy
          </Link>
          .
        </p>
      </Section>

      <Section title="9. Disclaimers and liability">
        <p>
          To the extent permitted by law, the service is provided without warranties beyond those
          expressly agreed in writing. Neither party is liable for indirect, incidental, special, or
          consequential loss. Nothing in these terms excludes liability that cannot lawfully be
          excluded or limits rights provided by applicable consumer law.
        </p>
      </Section>

      <Section title="10. Governing law and contact">
        <p>
          These terms are governed by the laws of South Africa. Disputes are subject to the
          jurisdiction of the competent South African courts unless a written service agreement
          provides otherwise.
        </p>
        <p>
          Questions about these terms may be sent to{" "}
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
