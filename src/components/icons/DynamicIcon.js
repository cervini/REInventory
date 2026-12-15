import React, { useEffect, useState } from 'react';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/solid';
import { getCachedIcons, loadIcons } from './iconLoader';

const DynamicIcon = ({ iconName, className }) => {
  const [iconsMap, setIconsMap] = useState(() => getCachedIcons());

  useEffect(() => {
    if (!iconName || iconsMap) return;
    let active = true;
    loadIcons().then((loaded) => {
      if (active) setIconsMap(loaded);
    });
    return () => { active = false; };
  }, [iconName, iconsMap]);

  if (!iconName || !iconsMap) {
    return null;
  }

  const IconComponent = iconsMap[iconName];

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
