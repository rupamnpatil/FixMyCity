import React from 'react';
import { Link } from 'react-router-dom';
import { supportEmail } from '../services/config';

export default function PrivacyPolicyPage() {
  return (
    <div className="civic-policy min-h-screen px-4 py-8 text-slate-800 sm:py-12">
      <div className="civic-panel civic-enter mx-auto max-w-3xl space-y-6 p-5 sm:p-8">
        <div className="border-b border-slate-200 pb-4 flex items-center justify-between flex-wrap gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-teal-600">
              FixMyCity Civic Platform
            </span>
            <h1 className="civic-page-heading mt-1">Privacy Policy</h1>
            <p className="text-xs text-slate-500 mt-1">Effective Date: November 2026</p>
          </div>
          <div className="flex gap-3 text-xs font-bold">
            <Link to="/support" className="text-teal-700 hover:underline">
              Help &amp; Support
            </Link>
            <Link to="/login/staff" className="text-slate-600 hover:underline">
              Admin Login
            </Link>
          </div>
        </div>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">1. Information We Collect</h2>
          <p>
            FixMyCity collects only the information needed to receive, verify, and resolve municipal civic infrastructure reports:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Account Details:</strong> Full name, email address, and optional phone number for citizen verification and status notifications.
            </li>
            <li>
              <strong>Civic Report Evidence:</strong> Photos you capture or upload of civic issues (potholes, streetlights, sanitation, water leaks, etc.) and written descriptions.
            </li>
            <li>
              <strong>Location Data:</strong> GPS coordinates of the reported issue (only when you actively drop a pin or tap "Use Current Location") so reports are routed to the correct municipal ward.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">2. How We Use Your Information</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Route infrastructure complaints automatically to the responsible municipal department.</li>
            <li>Display community issues on the public civic map to prevent duplicate filings and enable citizen upvoting.</li>
            <li>Send email verification codes and live status updates on your submitted tickets.</li>
          </ul>
          <p>We never sell, rent, or trade citizen personal data to third-party advertisers.</p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">3. Device Permissions</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Location:</strong> Used to center the civic map and pinpoint the exact coordinates of reported hazards.</li>
            <li><strong>Camera &amp; Photo Library:</strong> Used to attach photographic evidence of civic issues.</li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">4. Data Retention &amp; Account Deletion</h2>
          <p>
            You may permanently delete your FixMyCity account and associated personal data at any time directly inside the mobile app under{' '}
            <strong>Profile &rarr; Delete My Account</strong>. You can also use the <Link to="/support#account-deletion" className="font-bold text-teal-700 underline">web account deletion instructions</Link>. After password confirmation, your account and its links to citizen reports and votes are removed. Civic reports, photos, and issue locations may remain in the civic record.
          </p>
        </section>

        {supportEmail && <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">5. Contact Us</h2>
          <p>
            For privacy questions or data removal assistance, contact our support team at{' '}
            <a href={`mailto:${supportEmail}`} className="text-teal-700 font-bold hover:underline">
              {supportEmail}
            </a>
            .
          </p>
        </section>}
      </div>
    </div>
  );
}
