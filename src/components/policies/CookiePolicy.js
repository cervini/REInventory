import React from 'react';
import './Policy.css';

export default function CookiePolicy({ onClose }) {
  return (
    <div className="policy-page">
      <div className="policy-page__header">
        <button onClick={onClose} className="policy-page__back" aria-label="Back to main page">
          <svg xmlns="http://www.w3.org/2000/svg" className="policy-page__back-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
        </button>
        <h1 className="policy-page__title">Cookie Policy</h1>
        <div className="policy-page__spacer"></div> 
      </div>
      <p className="policy-page__date">Last updated: December 22, 2026</p>

      <div className="policy-page__content">
        <p>This policy explains how REInventory ("we," "us," and "our") uses cookies and similar local storage technologies. By using our application, you consent to the use of these technologies as described below.</p>
        
        <h2>What are Cookies and Local Storage?</h2>
        <p>Cookies are small data files placed on your device. We use modern browser technologies like <strong>Local Storage</strong> and <strong>IndexedDB</strong> which serve a similar purpose, allowing us to store small amounts of information directly in your browser to make the application function correctly.</p>

        <h2>How We Use These Technologies</h2>
        <p>We use these technologies for essential, functional purposes only. We <strong>do not</strong> use them for advertising, analytics, or tracking.</p>
        <ul>
          <li><strong>Authentication:</strong> When you sign in, Google Firebase Authentication uses <strong>IndexedDB</strong> to create a secure session and keep you logged in. This is strictly necessary for the application to work.</li>
          <li><strong>Cookie Consent:</strong> To remember your choice about this policy, we use <strong>Local Storage</strong> to store a simple "true" value once you accept. This prevents us from showing you the banner on every visit.</li>
          <li><strong>Announcements:</strong> Once you dismiss a "What's New" announcement, we store a simple "true" value in <strong>Local Storage</strong> so it is not shown to you again.</li>
          <li><strong>Item Compendium Cache:</strong> We keep a copy of the global item compendium in <strong>Local Storage</strong> so it loads faster and requires fewer database requests.</li>
          <li><strong>Custom Icons:</strong> We keep a cached copy of your uploaded custom icon pack and a short list of image URLs you recently used as item icons in <strong>Local Storage</strong>, so the icon picker opens quickly.</li>
        </ul>

        <h2>Third-Party Content and Links</h2>
        <p>The application loads typography from Google Fonts, which may involve your browser requesting font files from Google's servers. The "Support the project" link takes you to Ko-fi (ko-fi.com) only if you click it; we do not embed any Ko-fi scripts or widgets, and Ko-fi's own cookie and privacy policies apply once you visit their site.</p>

        <h2>How to Control Your Data</h2>
        <p>You have full control over the data stored in your browser. You can clear your browser's site data at any time through your browser's settings. Please note that clearing this data will log you out of the application, reset your cookie consent choice, and clear the cached compendium and icon data (which will be downloaded again when needed).</p>
      </div>
    </div>
  );
}