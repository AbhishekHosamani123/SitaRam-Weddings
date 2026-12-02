(() => {
  const LEGACY = {
    name: ["Shaadi"], day: ["Friday"], time: ["6 Pm Onwards"],
    dateLabel: ["29th Aug 2026"], city: ["Pune, Maharashtra"], note: ["More details below"],
  };
  function assign() {
    const events = self.__WEDDING_EVENTS__ || [];
    const closingText = typeof self.__WEDDING_CLOSING__ === 'string'
      ? self.__WEDDING_CLOSING__.trim()
      : '';
    const closingHeadings = [...document.querySelectorAll('[data-framer-name]')]
      .filter((el) => el.getAttribute('data-framer-name') === 'Looking Forward Heading');
    let changed = 0;
    if (closingText) {
      const closingHeading = closingHeadings.find((el) => el.querySelector('p'));
      const staleFallback = document.getElementById('srw-closing-message');
      if (closingHeading && staleFallback) staleFallback.remove();
      const closingMap = [...document.querySelectorAll('[data-framer-name]')]
        .find((el) => el.getAttribute('data-framer-name') === 'Location Map');
      const thingsToKnow = [...document.querySelectorAll('[data-framer-name]')]
        .find((el) => el.getAttribute('data-framer-name') === 'Things to Know');
      let closingCopy;
      let closingSection;
      if (closingHeading) {
        closingHeading.style.width = 'min(90vw, 42rem)';
        closingHeading.style.maxWidth = 'calc(100vw - 32px)';
        closingHeading.style.boxSizing = 'border-box';
        closingCopy = closingHeading.querySelector('p');
      } else {
        closingSection = staleFallback;
        if (!closingSection) {
          closingSection = document.createElement('section');
          closingSection.id = 'srw-closing-message';
          closingSection.setAttribute('aria-label', 'Closing message');
          const fallbackCopy = document.createElement('p');
          closingSection.appendChild(fallbackCopy);
        }
        closingSection.style.width = 'min(90vw, 42rem)';
        closingSection.style.maxWidth = 'calc(100vw - 32px)';
        closingSection.style.boxSizing = 'border-box';
        closingSection.style.position = thingsToKnow && thingsToKnow.parentElement ? 'absolute' : 'relative';
        closingSection.style.left = '50%';
        closingSection.style.transform = 'translateX(-50%)';
        closingSection.style.textAlign = 'center';
        if (thingsToKnow && thingsToKnow.parentElement) {
          thingsToKnow.parentElement.insertBefore(closingSection, thingsToKnow);
        } else if (!closingSection.parentNode) {
          document.body.appendChild(closingSection);
        }
        closingCopy = closingSection.querySelector('p');
      }
      if (closingCopy) {
        closingCopy.style.boxSizing = 'border-box';
        closingCopy.style.width = '100%';
        closingCopy.style.maxWidth = 'min(100%, 42rem)';
        closingCopy.style.margin = '0 auto';
        closingCopy.style.whiteSpace = 'normal';
        closingCopy.style.overflowWrap = 'anywhere';
        closingCopy.style.wordBreak = 'normal';
        if (!closingHeading) {
          closingCopy.style.fontFamily = '"IvyOra Display Medium", "IvyOra Display Medium Placeholder", sans-serif';
          closingCopy.style.fontSize = '21px';
          closingCopy.style.fontWeight = '500';
          closingCopy.style.lineHeight = '1.2';
          closingCopy.style.color = 'rgb(95, 37, 15)';
        }
        if (closingCopy.textContent !== closingText) {
          closingCopy.textContent = closingText;
          changed++;
        }
      }
      if (closingSection && closingMap && thingsToKnow && thingsToKnow.parentElement) {
        const parentRect = thingsToKnow.parentElement.getBoundingClientRect();
        const mapRect = closingMap.getBoundingClientRect();
        const sectionHeight = closingSection.getBoundingClientRect().height;
        closingSection.style.top = (mapRect.top - parentRect.top - sectionHeight - 16) + 'px';
      }
      if (closingMap) {
        closingMap.style.translate = 'none';
        if (thingsToKnow) thingsToKnow.style.translate = 'none';
        const clearance = 16;
        const shift = closingHeading
          ? Math.max(0, closingHeading.getBoundingClientRect().bottom
            + clearance - closingMap.getBoundingClientRect().top)
          : 0;
        if (shift > 0) closingMap.style.translate = '0 ' + shift + 'px';
        if (thingsToKnow) {
          const detailsShift = Math.max(0, closingMap.getBoundingClientRect().bottom
            + clearance - thingsToKnow.getBoundingClientRect().top);
          if (detailsShift > 0) thingsToKnow.style.translate = '0 ' + detailsShift + 'px';
        }
      }
    } else {
      const fallback = document.getElementById('srw-closing-message');
      if (fallback) fallback.remove();
    }
    const cards = [...document.querySelectorAll('[data-framer-name]')]
      .filter((timeline) => /Wedding Timeline$/.test(timeline.getAttribute('data-framer-name') || ''))
      .flatMap((timeline) => [...timeline.querySelectorAll('div[data-framer-name]')])
      .filter((el) => /^[1-6]$/.test(el.getAttribute('data-framer-name')) && el.querySelector('p'));
    for (const card of cards) {
      const n = +card.getAttribute('data-framer-name');
      const ev = events[n - 1];
      if (!ev) { if (card.style.display !== 'none') { card.style.display = 'none'; changed++; } continue; }
      if (card.style.display === 'none') { card.style.display = ''; changed++; }
      const cardW = card.getBoundingClientRect().width;
      const ps = [...card.querySelectorAll('p')];
      for (const p of ps) {
        // Custom event text can be longer than the template's defaults. Each row
        // is an absolutely positioned single-line slot, so a wrapped extra line
        // lands on top of the next row. Keep data rows on one line (the template
        // ships white-space:pre), widen the shrink-to-fit row box to the card's
        // inner width, and shrink the font only when a line still doesn't fit.
        // The note is the last row, so it alone may wrap downward into the
        // frame's decorative space.
        const t = (p.textContent || '').trim();
        let key = null;
        for (const k of Object.keys(LEGACY)) {
          if (LEGACY[k].includes(t)) { key = k; break; }
        }
        if (!key && t) {
          for (const k of Object.keys(LEGACY)) {
            if (String(ev[k] || '') === t) { key = k; break; }
          }
        }
        if (key) {
          const value = ev[key];
          if (typeof value === 'string' && p.textContent !== value) { p.textContent = value; changed++; }
        }
        const isNote = key === 'note';
        p.style.whiteSpace = isNote ? 'pre-wrap' : 'pre';
        p.style.overflowWrap = isNote ? 'anywhere' : 'normal';
        p.style.maxWidth = '100%';
        // widening the row box makes its own text alignment matter — the event
        // title has no --framer-text-alignment of its own and would hug the box's
        // left edge instead of staying centered in the card
        p.style.textAlign = 'center';
        const parent = p.parentElement;
        if (parent) {
          parent.style.maxWidth = '100%';
          // the row's centering transform keeps it centered while it is wider
          parent.style.width = 'calc(100% - 20px)';
        }
        if (cardW > 40 && !isNote) {
          const fs = parseFloat(getComputedStyle(p).fontSize) || 13;
          const avail = cardW - 20;
          if (p.scrollWidth > avail && fs > 8) {
            p.style.fontSize = Math.max(8, Math.floor((fs * avail / p.scrollWidth) * 10) / 10) + 'px';
          }
        }
      }
    }
    const locationFrame = [...document.querySelectorAll('[data-framer-name]')]
      .find((el) => el.getAttribute('data-framer-name') === 'Location Map');
    const map = locationFrame && locationFrame.querySelector(
      '[role="region"][aria-label^="Map showing"], [role="link"][aria-label^="Open "]'
    );
    const mapArea = map && map.parentElement;
    const venue = events[0];
    if (map && mapArea && venue) {
      const locationLayout = mapArea.parentElement;
      const siblings = locationLayout ? [...locationLayout.children].filter((el) => el !== mapArea) : [];

      // the section's decorative backdrop image spans the whole area and
      // intercepts clicks (map, recenter, copy button) — let them pass through
      const bgWrap = [...document.querySelectorAll('[data-framer-name]')]
        .find((el) => el.getAttribute('data-framer-name') === 'Location & Countdown BG');
      if (bgWrap) {
        let bgImgHost = bgWrap.querySelector('img');
        if (bgImgHost) bgImgHost = bgImgHost.parentElement;
        if (bgImgHost) bgImgHost.style.pointerEvents = 'none';
        const bgImg = bgWrap.querySelector('img');
        if (bgImg) bgImg.style.pointerEvents = 'none';
      }

      // venue area: the sibling that holds the venue card (title/address/copy button)
      const venueArea = siblings.find((el) =>
        el.querySelector && el.querySelector('button[aria-label="Copy address to clipboard"]')
      ) || siblings.find((el) => el.children.length >= 2);
      const venueCard = venueArea && venueArea.querySelector('button[aria-label="Copy address to clipboard"]')
        ? venueArea.querySelector('button[aria-label="Copy address to clipboard"]').closest('div')
        : null;

      // single-venue mode: hide the multi-location tab buttons only — never the
      // venue card area itself (a previous version hid the whole area here)
      const isLocTab = (b) => /^Location(?:\s|$)/.test((b.textContent || '').trim());
      for (const b of [...(locationLayout || document).querySelectorAll('button')].filter(isLocTab)) {
        // climb while every sibling is also a Location tab — hide the whole tab row,
        // stopping before anything that contains the venue card
        let target = b;
        for (let up = 0; up < 5; up++) {
          const parent = target.parentElement;
          if (!parent || parent === venueArea || parent === locationLayout) break;
          const kids = [...parent.children];
          if (kids.length && kids.every((c) => c === target || (c.tagName === 'BUTTON' && isLocTab(c)))) {
            target = parent;
          } else break;
        }
        if (venueArea && (target === venueArea || venueArea.contains(target))) {
          // tabs share a wrapper with the venue card — hide the button's own row
          let inner = b.parentElement;
          while (inner && inner !== venueArea && inner.children.length === 1) inner = inner.parentElement;
          (inner && inner !== venueArea ? inner : b).style.display = 'none';
        } else {
          target.style.display = 'none';
        }
      }

      const venueName = venue.venueName || venue.name || '';
      const streetAddress = venue.venueAddress || '';
      const cityParts = (venue.city || '').split(',').map((part) => part.trim()).filter(Boolean);
      const venueAddress = [streetAddress, ...cityParts.filter((part) =>
        !streetAddress.toLowerCase().includes(part.toLowerCase())
      )].filter(Boolean).join(', ');
      if (venueName && venueCard && venueCard.children[0]) venueCard.children[0].textContent = venueName;
      if (venueAddress && venueCard && venueCard.children[1]) venueCard.children[1].textContent = venueAddress;

      // copy-address-to-clipboard button (template ships it without a handler;
      // the section's full-size background image paints over it, so lift it —
      // and the frame clip cuts the card's bottom, so pin it to the top-right)
      const copyBtn = venueCard && venueCard.querySelector('button[aria-label="Copy address to clipboard"]');
      if (copyBtn) {
        copyBtn.style.zIndex = '500';
        copyBtn.style.top = '16px';
        copyBtn.style.bottom = 'auto';
        if (!copyBtn.dataset.srwCopyBound) {
        copyBtn.dataset.srwCopyBound = '1';
        copyBtn.addEventListener('click', () => {
          const text = [venueName, venueAddress].filter(Boolean).join(', ');
          const flash = () => {
            copyBtn.style.background = 'rgba(255, 255, 255, 0.45)';
            copyBtn.setAttribute('aria-label', 'Address copied to clipboard');
            setTimeout(() => {
              copyBtn.style.background = '';
              copyBtn.setAttribute('aria-label', 'Copy address to clipboard');
            }, 1600);
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(flash).catch(() => {
              // clipboard API can reject without a user gesture — fall back
              const ta = document.createElement('textarea');
              ta.value = text;
              ta.style.position = 'fixed';
              ta.style.opacity = '0';
              document.body.appendChild(ta);
              ta.select();
              try { document.execCommand('copy'); flash(); } catch { /* ignore */ }
              ta.remove();
            });
          } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); flash(); } catch { /* ignore */ }
            ta.remove();
          }
        });
        }
      }

      const query = venue.lat && venue.lng
        ? venue.lat + ',' + venue.lng
        : [venueName, venueAddress].filter(Boolean).join(', ');
      const mapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
      const mapsLink = locationFrame.querySelector('a[href*="google.com/maps"]');
      if (mapsLink) {
        mapsLink.href = mapsUrl;
        mapsLink.setAttribute('aria-label', 'Open ' + (venueName || 'wedding venue') + ' in Google Maps');
      }
      const mapTitle = 'Map showing ' + (venueName || venueAddress || 'wedding venue');
      map.setAttribute('role', 'region');
      map.setAttribute('aria-label', mapTitle);

      if (venue.lat && venue.lng) {
        // coordinates present — the page bundle carries them in the Framer Map
        // component's config, so let the template's native Leaflet map render
        // (full pan/zoom + working recenter). Remove any fallback embed.
        const staleFrame = map.querySelector('iframe[data-wedding-map]');
        if (staleFrame) staleFrame.remove();
      } else {
        // no coordinates — fall back to a Google embed keyed on the address
        const embedUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(query) + '&output=embed';
        let mapFrame = map.querySelector('iframe[data-wedding-map]');
        if (!mapFrame) {
          map.innerHTML = '';
          mapFrame = document.createElement('iframe');
          mapFrame.dataset.weddingMap = 'true';
          mapFrame.setAttribute('loading', 'lazy');
          mapFrame.setAttribute('allowfullscreen', '');
          mapFrame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
          mapFrame.style.position = 'absolute';
          mapFrame.style.inset = '0';
          mapFrame.style.width = '100%';
          mapFrame.style.height = '100%';
          mapFrame.style.border = '0';
          mapFrame.style.zIndex = '1000';
          map.appendChild(mapFrame);
        }
        mapFrame.title = mapTitle;
        if (mapFrame.src !== embedUrl) mapFrame.src = embedUrl;
        map.style.position = 'relative';
        map.style.minHeight = '320px';
        map.style.overflow = 'hidden';
      }

      // the template's "Location Frame" clips its content — shrink the map/venue
      // row to the frame's visible budget so the venue card's copy button and
      // the map controls stay inside the visible (and clickable) area
      const clipFrame = locationFrame.closest('[data-framer-name="Location Frame"]');
      if (clipFrame) {
        const fr = clipFrame.getBoundingClientRect();
        const rr = locationLayout.getBoundingClientRect();
        const avail = fr.bottom - rr.top;
        if (avail > 250 && rr.height > avail + 2) {
          locationLayout.style.height = Math.round(avail) + 'px';
          for (const kid of locationLayout.children) kid.style.height = '100%';
          map.style.height = '100%';
        }
      }
    }
    return changed;
  }
  // Never touch the DOM before React has hydrated the Framer page: changing
  // text or nodes the server rendered makes hydration fail (#418/#425), React
  // then re-renders the whole page and the intro animations break. A node is
  // hydrated once React has attached its fiber to it.
  const started = Date.now();
  const HYDRATION_TIMEOUT = 15000;
  function isHydrated(el) {
    for (const key in el) if (key.startsWith('__reactFiber$')) return true;
    return false;
  }
  function pageHydrated() {
    const layers = document.querySelectorAll('#main [data-framer-name]');
    if (!layers.length) return false;
    for (const el of layers) if (!isHydrated(el)) return false;
    return true;
  }
  let ready = false;
  let retryTimer;
  function run() {
    if (!ready) {
      ready = pageHydrated() || Date.now() - started > HYDRATION_TIMEOUT;
      if (!ready) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(run, 150);
        return;
      }
    }
    assign();
  }
  const delays = [0, 400, 1200, 2500, 4000, 6000, 8000, 10000, 12000, 16000];
  delays.forEach((d) => setTimeout(run, d));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  window.addEventListener('load', run);
  const stop = Date.now() + 30000;
  let observerTimer;
  const observer = new MutationObserver(() => {
    if (Date.now() > stop) { observer.disconnect(); return; }
    clearTimeout(observerTimer);
    observerTimer = setTimeout(run, 50);
  });
  const root = document.documentElement;
  if (root) observer.observe(root, { childList: true, subtree: true, characterData: true });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(run, 100);
  });
  self.__WD_APPLY__ = function (events) {
    if (Array.isArray(events)) self.__WEDDING_EVENTS__ = events;
    return assign();
  };
})();
