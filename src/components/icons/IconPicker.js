import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowUpTrayIcon, LinkIcon, Squares2X2Icon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { auth } from '../../firebase';
import useDialog from '../../hooks/useDialog';
import { getCachedIcons, loadIcons } from './iconLoader';
import DynamicIcon from './DynamicIcon';
import {
  MAX_CUSTOM_ICONS,
  deleteUserCustomIcon,
  detectOpaqueWhiteCorners,
  fetchUserIconPack,
  formatCustomIconValue,
  formatUrlIconValue,
  getCachedUserIconPack,
  getRecentUrlIcons,
  isValidExternalIconUrl,
  loadImageFromFile,
  parseIconValue,
  removeRecentUrlIcon,
  renderImageToIconDataUrl,
  sanitizeIconName,
  saveRecentUrlIcon,
  saveUserCustomIcon,
} from '../../utils/customIconUtils';
import './IconPicker.css';

const IconPicker = ({ onSelectIcon, onClose, currentIcon = null }) => {
  const parsedCurrent = parseIconValue(currentIcon);
  const userId = auth?.currentUser?.uid || null;

  const [activeTab, setActiveTab] = useState(() => (parsedCurrent?.kind === 'url' ? 'url' : 'library'));
  const [searchTerm, setSearchTerm] = useState('');
  const [iconStyle, setIconStyle] = useState(() => (parsedCurrent?.mode === 'color' ? 'color' : 'silhouette'));

  // Built-in SVG icons
  const [iconList, setIconList] = useState(() => {
    const cached = getCachedIcons();
    return cached ? Object.keys(cached) : [];
  });

  // User uploaded custom icons (Firestore pack + local cache)
  const [customIcons, setCustomIcons] = useState(() => (userId ? getCachedUserIconPack(userId) || [] : []));
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [deletingIconId, setDeletingIconId] = useState(null);

  // Recent external URL icons (localStorage)
  const [recentUrlIcons, setRecentUrlIcons] = useState(() => getRecentUrlIcons());

  // Upload state
  const [uploadName, setUploadName] = useState('');
  const [loadedImage, setLoadedImage] = useState(null);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(false);
  const [compressedPreview, setCompressedPreview] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef(null);

  // URL state
  const [urlInput, setUrlInput] = useState(() => (parsedCurrent?.kind === 'url' ? parsedCurrent.src : ''));
  const [urlName, setUrlName] = useState('');
  const [urlPreviewError, setUrlPreviewError] = useState(false);
  const [urlError, setUrlError] = useState('');

  const formId = useId();
  const dialogRef = useDialog({ onClose, busy: uploadBusy || Boolean(deletingIconId) });

  useEffect(() => {
    if (iconList.length > 0) return;
    let active = true;
    loadIcons().then((loaded) => {
      if (active) setIconList(Object.keys(loaded));
    });
    return () => {
      active = false;
    };
  }, [iconList.length]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoadingCustom(true);
    fetchUserIconPack(userId)
      .then((icons) => {
        if (active) setCustomIcons(icons);
      })
      .catch(() => {
        // Keep cached icons if offline
      })
      .finally(() => {
        if (active) setLoadingCustom(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  // Re-compress upload preview whenever loadedImage or removeWhiteBg changes
  useEffect(() => {
    if (!loadedImage) {
      setCompressedPreview('');
      return;
    }
    try {
      const dataUrl = renderImageToIconDataUrl(loadedImage, { removeWhiteBg });
      setCompressedPreview(dataUrl);
      setUploadError('');
    } catch (err) {
      setCompressedPreview('');
      setUploadError(err.message || 'Could not compress this image.');
    }
  }, [loadedImage, removeWhiteBg]);

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadBusy(true);
    try {
      const img = await loadImageFromFile(file);
      const whiteCorners = detectOpaqueWhiteCorners(img);
      setUploadName(sanitizeIconName(file.name));
      setRemoveWhiteBg(whiteCorners);
      setLoadedImage(img);
    } catch (err) {
      setLoadedImage(null);
      setCompressedPreview('');
      setUploadError(err.message || 'Could not load image file.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleSaveUpload = async (event) => {
    event.preventDefault();
    if (uploadBusy || !compressedPreview) return;
    if (!userId) {
      setUploadError('Sign in to upload custom icons.');
      return;
    }
    setUploadError('');
    setUploadBusy(true);
    try {
      const saved = await saveUserCustomIcon(userId, {
        name: uploadName || 'Custom icon',
        src: compressedPreview,
        mode: iconStyle,
      });
      setCustomIcons((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      onSelectIcon(formatCustomIconValue(userId, saved.id, iconStyle));
    } catch (err) {
      setUploadError(err.message || 'Could not save custom icon. Please try again.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleDeleteCustomIcon = async (iconId, iconLabel) => {
    if (!userId || deletingIconId) return;
    setDeletingIconId(iconId);
    setUploadError('');
    try {
      const remaining = await deleteUserCustomIcon(userId, iconId);
      setCustomIcons(remaining);
    } catch {
      setUploadError(`Could not delete "${iconLabel}". Please try again.`);
    } finally {
      setDeletingIconId(null);
    }
  };

  const handleApplyUrl = (event) => {
    event.preventDefault();
    setUrlError('');
    try {
      const formatted = formatUrlIconValue(urlInput, iconStyle);
      const updatedRecent = saveRecentUrlIcon({
        name: urlName,
        src: urlInput.trim(),
        mode: iconStyle,
      });
      setRecentUrlIcons(updatedRecent);
      onSelectIcon(formatted);
    } catch (err) {
      setUrlError(err.message || 'Enter a valid https:// image URL.');
    }
  };

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const filteredBuiltIn = iconList.filter((iconName) =>
    iconName.toLowerCase().replace(/_/g, ' ').includes(normalizedSearch)
  );
  const filteredCustom = customIcons.filter((icon) =>
    String(icon.name || '').toLowerCase().includes(normalizedSearch)
  );
  const filteredRecentUrls = recentUrlIcons.filter((icon) =>
    String(icon.name || '').toLowerCase().includes(normalizedSearch)
  );

  const validTypedUrl = isValidExternalIconUrl(urlInput) ? urlInput.trim() : '';
  const approxKb = compressedPreview ? Math.max(1, Math.round((compressedPreview.length * 0.75) / 1024)) : 0;
  const quotaReached = customIcons.length >= MAX_CUSTOM_ICONS;

  const renderStyleToggle = () => (
    <div className="icon-picker__style-bar" role="group" aria-label="Custom icon color style">
      <span className="icon-picker__style-label">Custom icon style:</span>
      <div className="icon-picker__style-options">
        <button
          type="button"
          aria-pressed={iconStyle === 'silhouette'}
          onClick={() => setIconStyle('silhouette')}
          className={`icon-picker__style-btn${iconStyle === 'silhouette' ? ' icon-picker__style-btn--active' : ''}`}
        >
          Silhouette (App style)
        </button>
        <button
          type="button"
          aria-pressed={iconStyle === 'color'}
          onClick={() => setIconStyle('color')}
          className={`icon-picker__style-btn${iconStyle === 'color' ? ' icon-picker__style-btn--active' : ''}`}
        >
          Original colors
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="icon-picker"
      onClick={(event) => {
        if (event.target === event.currentTarget && !uploadBusy && !deletingIconId) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="icon-picker__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${formId}-title`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="icon-picker__header">
          <h2 id={`${formId}-title`} className="icon-picker__title">Choose an Icon</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={uploadBusy || Boolean(deletingIconId)}
            className="icon-picker__close"
            aria-label="Close icon picker"
            title="Close"
          >
            <XMarkIcon aria-hidden="true" />
          </button>
        </div>

        <div className="icon-picker__tabs" role="tablist" aria-label="Icon sources">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'library'}
            onClick={() => setActiveTab('library')}
            className={`icon-picker__tab${activeTab === 'library' ? ' icon-picker__tab--active' : ''}`}
          >
            <Squares2X2Icon aria-hidden="true" />
            <span>Library</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            onClick={() => setActiveTab('upload')}
            className={`icon-picker__tab${activeTab === 'upload' ? ' icon-picker__tab--active' : ''}`}
          >
            <ArrowUpTrayIcon aria-hidden="true" />
            <span>Upload ({customIcons.length}/{MAX_CUSTOM_ICONS})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'url'}
            onClick={() => setActiveTab('url')}
            className={`icon-picker__tab${activeTab === 'url' ? ' icon-picker__tab--active' : ''}`}
          >
            <LinkIcon aria-hidden="true" />
            <span>Image URL</span>
          </button>
        </div>

        {activeTab === 'library' && (
          <div className="icon-picker__library">
            <input
              data-dialog-autofocus
              aria-label="Search icons"
              type="text"
              placeholder="Search icons..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="icon-picker__search"
              autoFocus
            />

            {(customIcons.length > 0 || recentUrlIcons.length > 0) && renderStyleToggle()}

            {uploadError && (
              <p role="alert" className="icon-picker__error">{uploadError}</p>
            )}

            <div className="icon-picker__scroll">
              {userId && (filteredCustom.length > 0 || (loadingCustom && customIcons.length === 0)) && (
                <section className="icon-picker__section" aria-label="My uploaded icons">
                  <div className="icon-picker__section-header">
                    <h3 className="icon-picker__section-title">
                      My Uploaded Icons ({customIcons.length}/{MAX_CUSTOM_ICONS})
                    </h3>
                  </div>
                  <div className="icon-picker__grid">
                    {filteredCustom.map((custom) => {
                      const previewValue = formatCustomIconValue(userId, custom.id, iconStyle);
                      const isDeleting = deletingIconId === custom.id;
                      return (
                        <div key={custom.id} className="icon-picker__custom-cell">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => onSelectIcon(previewValue)}
                            className="icon-picker__option icon-picker__option--custom"
                            title={custom.name}
                            aria-label={`Select ${custom.name}`}
                          >
                            <DynamicIcon iconName={previewValue} className="icon-picker__icon" />
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(deletingIconId)}
                            onClick={() => handleDeleteCustomIcon(custom.id, custom.name)}
                            className="icon-picker__delete-badge"
                            title={`Delete ${custom.name}`}
                            aria-label={`Delete ${custom.name}`}
                          >
                            <TrashIcon aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {filteredRecentUrls.length > 0 && (
                <section className="icon-picker__section" aria-label="Recent linked icons">
                  <div className="icon-picker__section-header">
                    <h3 className="icon-picker__section-title">Linked URL Icons</h3>
                  </div>
                  <div className="icon-picker__grid">
                    {filteredRecentUrls.map((entry) => {
                      const value = `url:${iconStyle}:${entry.src}`;
                      return (
                        <div key={entry.src} className="icon-picker__custom-cell">
                          <button
                            type="button"
                            onClick={() => onSelectIcon(value)}
                            className="icon-picker__option icon-picker__option--custom"
                            title={entry.name}
                            aria-label={`Select ${entry.name}`}
                          >
                            <DynamicIcon iconName={value} className="icon-picker__icon" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecentUrlIcons(removeRecentUrlIcon(entry.src))}
                            className="icon-picker__delete-badge"
                            title={`Remove ${entry.name}`}
                            aria-label={`Remove ${entry.name}`}
                          >
                            <XMarkIcon aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="icon-picker__section" aria-label="Built-in icons">
                {(customIcons.length > 0 || recentUrlIcons.length > 0) && (
                  <div className="icon-picker__section-header">
                    <h3 className="icon-picker__section-title">Built-in Icons</h3>
                  </div>
                )}
                <div className="icon-picker__grid">
                  {filteredBuiltIn.map((iconName) => (
                    <button
                      key={iconName}
                      type="button"
                      onClick={() => onSelectIcon(iconName)}
                      className="icon-picker__option"
                      title={iconName.replace(/_/g, ' ')}
                      aria-label={iconName.replace(/_/g, ' ')}
                    >
                      <DynamicIcon iconName={iconName} className="icon-picker__icon" />
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'upload' && (
          <form onSubmit={handleSaveUpload} className="icon-picker__panel">
            <p className="icon-picker__hint">
              Images are smoothly resized to 128×128 icons so they match built-in icons without pixelation.
              You can store up to <strong>{MAX_CUSTOM_ICONS}</strong> uploaded icons ({customIcons.length}/{MAX_CUSTOM_ICONS} used), or use the <strong>Image URL</strong> tab with no limit.
            </p>

            {quotaReached && (
              <p role="alert" className="icon-picker__error">
                You have reached all {MAX_CUSTOM_ICONS} upload slots. Delete an unused uploaded icon in the Library tab, or link an external URL instead.
              </p>
            )}

            <div className="icon-picker__file-row">
              <input
                ref={fileInputRef}
                id={`${formId}-file`}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                onChange={handleFileChange}
                disabled={uploadBusy || quotaReached}
                className="icon-picker__file-input"
              />
              <label
                htmlFor={`${formId}-file`}
                className={`icon-picker__file-button${uploadBusy || quotaReached ? ' icon-picker__file-button--disabled' : ''}`}
              >
                <ArrowUpTrayIcon aria-hidden="true" />
                <span>{loadedImage ? 'Choose a different image...' : 'Choose image file...'}</span>
              </label>
              {compressedPreview && (
                <span className="icon-picker__size-badge">Compressed: ~{approxKb} KB</span>
              )}
            </div>

            {renderStyleToggle()}

            {loadedImage && (
              <>
                <div className="icon-picker__field-group">
                  <label htmlFor={`${formId}-upload-name`} className="icon-picker__label">Icon name</label>
                  <input
                    id={`${formId}-upload-name`}
                    type="text"
                    maxLength={40}
                    required
                    value={uploadName}
                    onChange={(e) => setUploadName(e.target.value)}
                    className="icon-picker__input"
                  />
                </div>

                <label className="icon-picker__checkbox-row">
                  <input
                    type="checkbox"
                    checked={removeWhiteBg}
                    onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                  />
                  <span>Remove solid white background</span>
                </label>

                {compressedPreview && (
                  <div className="icon-picker__preview-row" aria-label="Icon preview">
                    <div className="icon-picker__preview-card item-type--gear">
                      <div className={`inventory-item__icon${iconStyle === 'color' ? ' inventory-item__icon--color' : ''}`}>
                        <img
                          src={compressedPreview}
                          alt="Grid tile preview"
                          className={`inventory-item__icon-image dynamic-icon__img ${iconStyle === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette'}`}
                        />
                      </div>
                      <span className={`inventory-item__name${iconStyle === 'color' ? ' inventory-item__name--over-color' : ''}`}>
                        {uploadName || 'Sample'}
                      </span>
                    </div>
                    <div className="icon-picker__preview-card icon-picker__preview-card--badge item-type--gear">
                      <img
                        src={compressedPreview}
                        alt="Compendium badge preview"
                        className={`dynamic-icon__img ${iconStyle === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette'}`}
                      />
                    </div>
                    <span className="icon-picker__preview-caption">Grid &amp; Compendium preview</span>
                  </div>
                )}
              </>
            )}

            {uploadError && (
              <p role="alert" className="icon-picker__error">{uploadError}</p>
            )}

            <div className="icon-picker__panel-actions">
              <button
                type="submit"
                disabled={uploadBusy || quotaReached || !compressedPreview || !uploadName.trim()}
                className="icon-picker__primary"
              >
                {uploadBusy ? 'Saving...' : 'Save & Use Icon'}
              </button>
            </div>
          </form>
        )}

        {activeTab === 'url' && (
          <form onSubmit={handleApplyUrl} className="icon-picker__panel">
            <p className="icon-picker__hint">
              Paste a direct <code>https://</code> link to an image (PNG, WebP, SVG, GIF, or JPG). Linked URLs use zero account storage slots.
            </p>

            <div className="icon-picker__field-group">
              <label htmlFor={`${formId}-url-input`} className="icon-picker__label">Image URL</label>
              <input
                id={`${formId}-url-input`}
                type="url"
                required
                maxLength={500}
                placeholder="https://example.com/item-icon.png"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setUrlPreviewError(false);
                  setUrlError('');
                }}
                className="icon-picker__input"
              />
            </div>

            <div className="icon-picker__field-group">
              <label htmlFor={`${formId}-url-name`} className="icon-picker__label">Label (optional, for quick reuse)</label>
              <input
                id={`${formId}-url-name`}
                type="text"
                maxLength={40}
                placeholder="Flame blade"
                value={urlName}
                onChange={(e) => setUrlName(e.target.value)}
                className="icon-picker__input"
              />
            </div>

            {renderStyleToggle()}

            {validTypedUrl && !urlPreviewError && (
              <div className="icon-picker__preview-row" aria-label="URL icon preview">
                <div className="icon-picker__preview-card item-type--magic">
                  <div className={`inventory-item__icon${iconStyle === 'color' ? ' inventory-item__icon--color' : ''}`}>
                    <img
                      src={validTypedUrl}
                      alt="URL grid preview"
                      referrerPolicy="no-referrer"
                      onError={() => setUrlPreviewError(true)}
                      className={`inventory-item__icon-image dynamic-icon__img ${iconStyle === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette'}`}
                    />
                  </div>
                  <span className={`inventory-item__name${iconStyle === 'color' ? ' inventory-item__name--over-color' : ''}`}>
                    {urlName || 'Sample'}
                  </span>
                </div>
                <div className="icon-picker__preview-card icon-picker__preview-card--badge item-type--magic">
                  <img
                    src={validTypedUrl}
                    alt="URL badge preview"
                    referrerPolicy="no-referrer"
                    onError={() => setUrlPreviewError(true)}
                    className={`dynamic-icon__img ${iconStyle === 'color' ? 'dynamic-icon__img--color' : 'dynamic-icon__img--silhouette'}`}
                  />
                </div>
                <span className="icon-picker__preview-caption">Grid &amp; Compendium preview</span>
              </div>
            )}

            {validTypedUrl && urlPreviewError && (
              <p role="alert" className="icon-picker__error">
                Could not load an image from this URL. Check that it links directly to an image file.
              </p>
            )}

            {urlError && (
              <p role="alert" className="icon-picker__error">{urlError}</p>
            )}

            <div className="icon-picker__panel-actions">
              <button
                type="submit"
                disabled={!validTypedUrl}
                className="icon-picker__primary"
              >
                Use Image URL
              </button>
            </div>
          </form>
        )}

        <div className="icon-picker__footer">
          <button
            type="button"
            disabled={uploadBusy || Boolean(deletingIconId)}
            onClick={onClose}
            className="icon-picker__cancel"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default IconPicker;
