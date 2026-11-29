import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { supportEmail } from '../services/config';
import SearchField from '../components/SearchField';

const questions = [
  { title: 'How do I report a civic issue?', answer: 'Sign in, verify your email or phone, then choose Report. Attach a photo, pin the location on the map, and describe the issue.' },
  { title: 'Why did FixMyCity suggest an existing report?', answer: 'If an open report in the same category is within 50 metres, you can upvote it or submit your photo as additional evidence.' },
  { title: 'How do I check whether a repair is complete?', answer: 'Open My Reports and select the ticket. The timeline shows staff updates and any completion photo.' },
  { title: 'How can I delete my account?', answer: 'Use the account deletion guide below. You can confirm the request from your profile.' },
];

export default function SupportPage() {
  const [search, setSearch] = useState('');
  const terms = search.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const matches = questions.filter(({ title, answer }) => {
    const text = `${title} ${answer}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  return (
    <div className="civic-policy min-h-screen px-4 py-8 text-slate-800 sm:py-12">
      <div className="civic-panel civic-enter mx-auto max-w-3xl space-y-6 p-5 sm:p-8">
        <div className="border-b border-slate-200 pb-4 flex items-center justify-between flex-wrap gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-teal-600">
              FixMyCity help
            </span>
            <h1 className="civic-page-heading mt-1">Support &amp; FAQ</h1>
            <p className="text-xs text-slate-500 mt-1">
              Guides for citizens and municipal officers.
            </p>
          </div>
          <div className="flex gap-3 text-xs font-bold">
            <Link to="/privacy" className="text-teal-700 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/login/staff" className="text-slate-600 hover:underline">
              Admin Login
            </Link>
          </div>
        </div>

        {supportEmail ? <section className="space-y-3 text-sm text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">Contact Support</h2>
          <a href={`mailto:${supportEmail}`} className="text-teal-700 font-bold hover:underline">{supportEmail}</a>
        </section> : <p className="text-sm text-slate-600">FixMyCity currently has no public support email. Use the guides below for help.</p>}
        <p className="text-sm text-slate-600">
          For an emergency in India, call <a className="font-semibold underline" href="tel:112">112</a>.
        </p>

        <section className="space-y-3 text-sm text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">Frequently Asked Questions</h2>

          <SearchField label="Search help articles" placeholder="Reports, accounts or repairs" value={search} onChange={setSearch} />
          {terms.length > 0 && <p role="status">{matches.length === 0
            ? 'No questions match that search.'
            : `${matches.length} matching ${matches.length === 1 ? 'question' : 'questions'}`}</p>}
          {matches.map(({ title, answer }) => (
            <details key={title} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <summary className="cursor-pointer font-bold text-slate-900">{title}</summary>
              <p className="mt-2 text-base leading-relaxed">{answer}</p>
            </details>
          ))}

          <div id="account-deletion" className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
            <h3 className="font-bold text-slate-900">Delete your FixMyCity account</h3>
            <ol className="ml-5 list-decimal space-y-1 text-base">
              <li><Link to="/login" className="font-bold text-blue-800 underline">Sign in to FixMyCity</Link>.</li>
              <li>Open <strong>Profile</strong> and choose <strong>Delete My Account</strong>.</li>
              <li>Enter your password and confirm the deletion.</li>
            </ol>
            <p className="text-xs leading-relaxed">
              This deletes your account and removes its links to citizen reports and votes. Civic reports, photos, and issue locations may remain in the civic record.
            </p>
            {supportEmail && <p className="text-xs leading-relaxed">
              For help with account deletion, email <a href={`mailto:${supportEmail}?subject=FixMyCity%20account%20deletion`} className="font-bold text-teal-700 underline">{supportEmail}</a>.
            </p>}
          </div>
        </section>
      </div>
    </div>
  );
}
