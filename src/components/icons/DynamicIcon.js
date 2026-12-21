import React, { useEffect, useState } from 'react';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/solid';
import { getCachedIcons, loadIcons } from './iconLoader';
import {
  getCachedUserIconPack,
  parseIconValue,
  resolveCustomIconEntry,
  subscribeToCustomIconPacks,
} from '../../utils/customIconUtils';
import './DynamicIcon.css';

const DynamicIcon = ({ iconName, className }) => {
  const parsed = parseIconValue(iconName);
  const [iconsMap, setIconsMap] = useState(() => getCachedIcons());
  const [customEntry, setCustomEntry] = useState(() => {
    if (parsed?.kind !== 'custom') return null;
    const cached = getCachedUserIconPack(parsed.uid);
    return cached ? cached.find((item) => item.id === parsed.iconId) || null : undefined;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [iconName]);

  useEffect(() => {
    if (!parsed || parsed.kind !== 'builtin' || iconsMap) return;
    let active = true;
    loadIcons().then((loaded) => {
      if (active) setIconsMap(loaded);
    });
    return () => {
      active = false;
    };
  }, [parsed, iconsMap]);

  useEffect(() => {
    if (!parsed || parsed.kind !== 'custom') {
      setCustomEntry(null);
      return;
    }

    let active = true;
    const cached = getCachedUserIconPack(parsed.uid);
    const initial = cached ? cached.find((item) => item.id === parsed.iconId) : undefined;
    if (initial) {
      setCustomEntry(initial);
    } else {
      setCustomEntry(undefined);
    }

    const syncFromPack = () => {
      if (!active) return;
      const latestPack = getCachedUserIconPack(parsed.uid);
      if (latestPack) {
        const match = latestPack.find((item) => item.id === parsed.iconId) || null;
        setCustomEntry(match);
      }
    };

    const unsubscribe = subscribeToCustomIconPacks(syncFromPack);

    if (!initial) {
      resolveCustomIconEntry(parsed.uid, parsed.iconId)
        .then((entry) => {
          if (active) setCustomEntry(entry);
        })
        .catch(() => {
          if (active) setCustomEntry(null);
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [iconName]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!parsed) {
    return null;
  }

  if (parsed.kind === 'url') {
    if (imgFailed) {
      return <QuestionMarkCircleIcon className={className} />;
    }
    const modeClass = parsed.mode === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette';
    return (
      <img
        src={parsed.src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${className || ''} dynamic-icon__img ${modeClass}`.trim()}
      />
    );
  }

  if (parsed.kind === 'custom') {
    if (customEntry === undefined) {
      return null;
    }
    if (!customEntry || !customEntry.src || imgFailed) {
      return <QuestionMarkCircleIcon className={className} />;
    }
    const effectiveMode = parsed.mode || customEntry.mode || 'silhouette';
    const modeClass = effectiveMode === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette';
    return (
      <img
        src={customEntry.src}
        alt=""
        aria-hidden="true"
        onError={() => setImgFailed(true)}
        className={`${className || ''} dynamic-icon__img ${modeClass}`.trim()}
      />
    );
  }

  if (!iconsMap) {
    return null;
  }

  const IconComponent = iconsMap[parsed.iconName];

  if (!IconComponent) {
    console.error(`Custom icon not found: ${iconName}`);
    return <QuestionMarkCircleIcon className={className} />;
  }

  return (
    <IconComponent
      className={className}
      width="100%"
      height="100%"
      style={{}}
    />
  );
};

export default DynamicIcon;
