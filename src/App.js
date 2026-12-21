import React, { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { Tooltip } from 'react-tooltip';
import { Toaster } from 'react-hot-toast';
import { auth, db } from './firebase';
import {
  DEFAULT_CAMPAIGN_THEME,
  applyCampaignThemeToDocument,
  resolveCampaignThemeId,
} from './utils/themeUtils';
import './App.css';

// Component imports
import InventoryGrid from './components/inventory/InventoryGrid';
import Auth from './components/auth/Auth';
import CampaignSelector from './components/campaign/CampaignSelector';
import ProfileSettings from './components/auth/ProfileSettings';
import AppHeader from './components/ui/AppHeader';
import CookieBanner from './components/cookies/CookieBanner';
import PrivacyPolicy from './components/policies/PrivacyPolicy';
import CookiePolicy from './components/policies/CookiePolicy';
import Compendium from './components/compendium/Compendium';

const readUrlParam = (key) => {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(key)?.trim();
  return value && !value.includes('/') ? value : null;
};

const syncCampaignUrl = (nextCampaignId) => {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const url = new URL(window.location.href);
  url.searchParams.delete('join');
  if (nextCampaignId) {
    url.searchParams.set('campaign', nextCampaignId);
  } else {
    url.searchParams.delete('campaign');
  }
  const nextPath = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, '', nextPath);
};

export default function App() {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [campaignId, setCampaignId] = useState(() => readUrlParam('campaign'));
  const [pendingJoinCode, setPendingJoinCode] = useState(() => readUrlParam('join'));
  const [campaignInfo, setCampaignInfo] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [currentPage, setCurrentPage] = useState('main'); // 'main', 'privacy', 'cookies', 'compendium'
  const [hasCookieConsent, setHasCookieConsent] = useState(() => !!localStorage.getItem('cookieConsent'));
  const tooltipRef = useRef(null);

  useEffect(() => {
    const closeTooltip = () => tooltipRef.current?.close({ delay: 0 });
    window.addEventListener('reinventory:close-tooltip', closeTooltip);
    return () => window.removeEventListener('reinventory:close-tooltip', closeTooltip);
  }, []);

  const handleSelectCampaign = useCallback((nextId) => {
    setCampaignId(nextId);
    setPendingJoinCode(null);
    syncCampaignUrl(nextId);
  }, []);

  const handleJoinCodeConsumed = useCallback(() => {
    setPendingJoinCode(null);
    syncCampaignUrl(null);
  }, []);
  
  /**
   * Monitor when the user logs in or logs out and set the related states accordingly
   */
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setUserProfile(null);
        setCampaignId(null);
        setCampaignInfo(null);
        setShowSettings(false);
        setCurrentPage('main');
        setLoading(false);
      }
    });

    return () => unsubscribeAuth(); // cleanup function
  }, []);

  /**
   * Listens for real-time updates to the user's profile document in Firestore
   * and updates the userProfile state accordingly.
   */
  useEffect(() => {
    if (user) {
      const userDocRef = doc(db, 'users', user.uid);
      const unsubscribeProfile = onSnapshot(userDocRef, (doc) => {
        if (doc.exists()) {
          setUserProfile(doc.data());
        }
        setLoading(false);
      });
      // Clean up the Firestore listener when the component unmounts or the user changes.
      return () => unsubscribeProfile();
    }
  }, [user]);

  useEffect(() => {
    if (!user || !campaignId) return;
    return onSnapshot(doc(db, 'campaigns', campaignId), (snapshot) => {
      const data = snapshot.exists() ? snapshot.data() : null;
      setCampaignInfo({
        id: campaignId,
        name: data?.name || (snapshot.exists() ? 'Unnamed campaign' : 'Campaign unavailable'),
        theme: resolveCampaignThemeId(data?.theme),
      });
    }, () => {
      setCampaignInfo({ id: campaignId, name: 'Campaign', theme: DEFAULT_CAMPAIGN_THEME });
    });
  }, [user, campaignId]);

  const activeCampaignTheme = user && campaignId && currentPage === 'main'
    ? resolveCampaignThemeId(campaignInfo?.id === campaignId ? campaignInfo.theme : DEFAULT_CAMPAIGN_THEME)
    : DEFAULT_CAMPAIGN_THEME;

  useEffect(() => {
    applyCampaignThemeToDocument(activeCampaignTheme);
    return () => applyCampaignThemeToDocument(DEFAULT_CAMPAIGN_THEME);
  }, [activeCampaignTheme]);

  const handleHome = () => {
    setCampaignId(null);
    setCampaignInfo(null);
    setCurrentPage('main');
    setShowSettings(false);
    syncCampaignUrl(null);
  };

  /**
   * Saves the user consent of the cookie policy in local storage to show
   * the cookie banner only if the user hasn't consented
   */
  const handleCookieConsent = () => {
    localStorage.setItem('cookieConsent', 'true');
    setHasCookieConsent(true);
  };

  /**
   * Determines which main component to render based on the application's
   * current state (loading, auth, consent, and selected campaign).
   * @returns {JSX.Element} The React component to be displayed.
   */
  const renderContent = () => {
    // These pages are always accessible, as they are for informational purposes.
    if (currentPage === 'privacy') {
      return <PrivacyPolicy onClose={() => setCurrentPage('main')} />;
    }
    if (currentPage === 'cookies') {
      return <CookiePolicy onClose={() => setCurrentPage('main')} />;
    }

    // Handle the initial loading state.S
    if (loading) {
      return <div>Loading...</div>;
    }

    // If there is no user, show the login/signup form.
    if (!user) {
      return <Auth onShowPolicy={() => setCurrentPage('privacy')} />;
    }

    // --- Core App Logic ---
    if (currentPage === 'compendium') {
        return <Compendium onClose={() => setCurrentPage('main')} />;
    }
    
    if (campaignId) {
      return <InventoryGrid 
        campaignId={campaignId} 
        user={user} 
        userProfile={userProfile}
        onLeaveCampaign={handleHome}
      />;
    } else {
      // having no current campaingId shows the CamapaignSelector component
      // therefore setting campaignId as null load the component
      return (
        <CampaignSelector
          onCampaignSelected={handleSelectCampaign}
          initialJoinCode={pendingJoinCode}
          onJoinCodeConsumed={handleJoinCodeConsumed}
        />
      );
    }
  };

  return (
    <div className="app">
      
      {/* Global components (toasts, tooltips) */}
      <Toaster 
        position="bottom-center"
        toastOptions={{
          style: {
            background: 'hsl(var(--color-surface))',
            color: 'hsl(var(--color-text-base))',
            border: '1px solid hsl(var(--color-accent) / 0.2)',
          },
        }}
      />
      <Tooltip
        ref={tooltipRef}
        id="item-tooltip"
        style={{ zIndex: 9, maxWidth: '300px' }}
        openOnClick={true}
        delayShow={200}
        clickable={true}
      />
      
      {/* Modals */}
      {showSettings && (
        <ProfileSettings 
          user={user}
          userProfile={userProfile}
          onClose={() => setShowSettings(false)}
        />
      )}

      <div className={`app__content${user && campaignId && currentPage === 'main' ? ' app__content--inventory' : ''}`}>
        <AppHeader
          user={user}
          userProfile={userProfile}
          campaignId={user && !loading && currentPage === 'main' ? campaignId : null}
          campaignName={campaignInfo?.id === campaignId ? campaignInfo.name : 'Campaign'}
          currentPage={currentPage}
          onHome={handleHome}
          onOpenProfile={() => setShowSettings(true)}
          onNavigate={setCurrentPage}
          onSignOut={() => auth.signOut()}
        />

        {/* Dinamically rendered page content */}
        <main className="app__body">
            {renderContent()}
          {!hasCookieConsent && <div className="app__consent-spacer" />}
        </main>
      </div>
      
      {/* Persistent banner */}
      <CookieBanner 
        isVisible={!hasCookieConsent} 
        onAccept={handleCookieConsent}
        onShowPolicy={() => setCurrentPage('cookies')} 
      />
    </div>
  );
}