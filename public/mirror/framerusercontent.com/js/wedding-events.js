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
      const ps = [...card.querySelectorAll('p')];
      for (const p of ps) {
        const t = (p.textContent || '').trim();
        for (const key of Object.keys(LEGACY)) {
          if (!LEGACY[key].includes(t)) continue;
          const value = ev[key];
          if (typeof value === 'string' && p.textContent !== value) { p.textContent = value; changed++; }
          break;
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
      const locationButtons = siblings.find((el) =>
        [...el.querySelectorAll('button')].some((button) => /^Location(?:\s|$)/.test(button.textContent.trim()))
      );
      const venueCard = siblings.find((el) => el !== locationButtons && el.children.length >= 2);
      const venueName = venue.venueName || venue.name || '';
      const streetAddress = venue.venueAddress || '';
      const cityParts = (venue.city || '').split(',').map((part) => part.trim()).filter(Boolean);
      const venueAddress = [streetAddress, ...cityParts.filter((part) =>
        !streetAddress.toLowerCase().includes(part.toLowerCase())
      )].filter(Boolean).join(', ');
      if (venueName && venueCard && venueCard.children[0]) venueCard.children[0].textContent = venueName;
      if (venueAddress && venueCard && venueCard.children[1]) venueCard.children[1].textContent = venueAddress;
      if (locationButtons) {
        locationButtons.style.display = 'none';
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
      map.setAttribute('role', 'region');
      map.setAttribute('aria-label', mapTitle);
      map.style.position = 'relative';
      map.style.minHeight = '320px';
      map.style.overflow = 'hidden';
    }
    return changed;
  }
  function run() { assign(); }
  const delays = [0, 400, 1200, 2500, 4000, 6000, 8000, 10000];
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
