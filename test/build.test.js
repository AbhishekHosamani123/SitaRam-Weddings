const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { runInNewContext } = require("node:vm");
const { test } = require("node:test");
const BUILD = require("../tools/build");

test("legacy timeline slots hide unused cards before hydration", () => {
  const html = [
    '<div class="framer-card" data-framer-name="1" style="will-change:transform"><p>Shaadi</p></div>',
    '<div class="framer-card" data-framer-name="2" style="will-change:transform"><p>Shaadi</p></div>',
  ].join("");

  const rendered = BUILD.applyEventSlots(html, [{ name: "Wedding", dateLabel: "13th Mar 2027" }]);
  assert.match(rendered, /data-framer-name="1" style="will-change:transform[^"]*"><p>Wedding<\/p>/);
  assert.match(rendered, /data-framer-name="2" style="display:none!important;will-change:transform/);
});

test("legacy event script scopes updates to the timeline and uses dateLabel", () => {
  const makeCard = (slot, text) => {
    const paragraph = { textContent: text };
    return {
      style: { display: "" },
      getAttribute: () => String(slot),
      querySelector: () => paragraph,
      querySelectorAll: () => [paragraph],
    };
  };
  const first = makeCard(1, "29th Aug 2026");
  const second = makeCard(2, "Shaadi");
  const unrelated = makeCard(2, "Shaadi");
  const timeline = {
    getAttribute: () => "2 â€” Wedding Timeline",
    querySelectorAll: () => [first, second],
  };
  const document = {
    body: {},
    readyState: "complete",
    querySelectorAll: (selector) => {
      if (selector === "[data-framer-name]") return [timeline, first, second, unrelated];
      if (selector === 'div[data-framer-name]') return [first, second, unrelated];
      return [];
    },
    getElementById: () => null,
    addEventListener: () => {},
  };
  const self = { __WEDDING_EVENTS__: [{ dateLabel: "13th Mar 2027" }] };

  runInNewContext(BUILD.weddingEventsScript(), {
    self,
    document,
    window: { addEventListener: () => {} },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
  });

  assert.equal(first.querySelector("p").textContent, "13th Mar 2027");
  assert.equal(second.style.display, "none");
  assert.equal(unrelated.style.display, "");
});

test("legacy event script appends a responsive closing message when the template has no slot", () => {
  const createBody = () => ({
    appendChild(element) { this.closingSection = element; },
  });
  let body = createBody();
  const documentElement = {};
  let observedRoot;
  let mutationCallback;
  function createElement(tagName) {
    return {
      tagName,
      style: {},
      children: [],
      setAttribute(name, value) { this[name] = value; },
      appendChild(element) { this.children.push(element); },
      querySelector(selector) { return selector === "p" ? this.children.find((child) => child.tagName === "p") : null; },
      textContent: "",
    };
  }
  const document = {
    get body() { return body; },
    documentElement,
    readyState: "complete",
    querySelectorAll: () => [],
    createElement,
    getElementById: (id) => id === "srw-closing-message" && body.closingSection && body.closingSection.id === id
      ? body.closingSection
      : null,
    addEventListener: () => {},
  };

  runInNewContext(BUILD.weddingEventsScript(), {
    self: { __WEDDING_EVENTS__: [], __WEDDING_CLOSING__: "With love, we look forward to celebrating with you." },
    document,
    window: { addEventListener: () => {} },
    MutationObserver: class {
      constructor(callback) { mutationCallback = callback; }
      observe(root) { observedRoot = root; }
      disconnect() {}
    },
    setTimeout: (callback) => { callback(); return 0; },
    clearTimeout: () => {},
    Date,
  });

  const section = body.closingSection;
  const copy = section.querySelector("p");
  assert.equal(section.id, "srw-closing-message");
  assert.equal(copy.textContent, "With love, we look forward to celebrating with you.");
  assert.equal(copy.style.whiteSpace, "normal");
  assert.equal(copy.style.maxWidth, "min(100%, 42rem)");
  assert.equal(observedRoot, documentElement);

  body = createBody();
  mutationCallback();
  assert.equal(body.closingSection.querySelector("p").textContent, "With love, we look forward to celebrating with you.");
});

test("legacy closing fallback stays above the map and before Things to Know", () => {
  const body = { appendChild(element) { this.appended = element; } };
  const parent = {
    children: [],
    getBoundingClientRect: () => ({ top: 100 }),
    insertBefore(element, reference) {
      const index = this.children.indexOf(reference);
      this.children.splice(index, 0, element);
      element.parentNode = this;
    },
  };
  const map = {
    style: {},
    getAttribute: () => "Location Map",
    getBoundingClientRect: () => ({ top: 300, bottom: 450 }),
    querySelector: () => null,
  };
  const thingsToKnow = {
    style: {},
    parentElement: parent,
    getAttribute: () => "Things to Know",
    getBoundingClientRect: () => ({ top: 500, bottom: 700 }),
  };
  parent.children.push(thingsToKnow);
  const document = {
    body,
    readyState: "complete",
    querySelectorAll: () => [map, thingsToKnow],
    getElementById: () => null,
    createElement(tagName) {
      return {
        tagName,
        style: {},
        children: [],
        setAttribute(name, value) { this[name] = value; },
        appendChild(element) { this.children.push(element); },
        querySelector(selector) { return selector === "p" ? this.children.find((child) => child.tagName === "p") : null; },
        getBoundingClientRect() {
          const top = parent.getBoundingClientRect().top + parseFloat(this.style.top || "0");
          return { top, bottom: top + 50, height: 50 };
        },
      };
    },
    addEventListener: () => {},
  };

  runInNewContext(BUILD.weddingEventsScript(), {
    self: { __WEDDING_EVENTS__: [], __WEDDING_CLOSING__: "With love, we look forward to celebrating with you." },
    document,
    window: { addEventListener: () => {} },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    Date,
  });

  const section = parent.children[0];
  assert.equal(parent.children[1], thingsToKnow);
  assert.equal(body.appended, undefined);
  assert.equal(section.id, "srw-closing-message");
  assert.equal(section.style.position, "absolute");
  assert.equal(section.style.top, "134px");
  assert.equal(section.querySelector("p").textContent, "With love, we look forward to celebrating with you.");
});

test("legacy location map embeds one event venue and retains its Google Maps link", () => {
  const mapAttributes = {};
  const mapFrameAttributes = {};
  const venueCard = {
    children: [{ textContent: "Venue Name" }, { textContent: "Full street address" }],
    querySelectorAll: () => [],
  };
  const locationButtons = {
    style: {},
    querySelectorAll: () => [{ textContent: "Location 1" }, { textContent: "Location 2" }],
  };
  const body = {
    closingSection: null,
    appendChild(element) { this.closingSection = element; },
  };
  function makeElement(tagName) {
    return {
      tagName,
      style: {},
      children: [],
      setAttribute(name, value) { this[name] = value; },
      appendChild(element) { this.children.push(element); },
      querySelector(selector) { return selector === "p" ? this.children.find((child) => child.tagName === "p") : null; },
      textContent: "",
    };
  }
  const mapLayout = { children: [], style: {} };
  const closingCopy = { style: {}, textContent: "Looking forward to see you" };
  const closingHeading = {
    style: {},
    getAttribute: () => "Looking Forward Heading",
    querySelector: (selector) => selector === "p" ? closingCopy : null,
    getBoundingClientRect: () => ({ bottom: 190 }),
  };
  const thingsToKnow = {
    style: { translate: "none" },
    getAttribute: () => "Things to Know",
    getBoundingClientRect: () => ({ top: 240 }),
  };
  const mapArea = {
    dataset: {},
    style: {},
    parentElement: mapLayout,
  };
  mapLayout.children = [mapArea, venueCard, locationButtons];
  const map = {
    parentElement: mapArea,
    style: {},
    innerHTML: "",
    setAttribute: (name, value) => { mapAttributes[name] = value; },
    querySelector: (selector) => selector === "iframe[data-wedding-map]" ? map.frame || null : null,
    appendChild(frame) { this.frame = frame; },
  };
  const locationFrame = {
    style: { translate: "none" },
    getAttribute: () => "Location Map",
    getBoundingClientRect: () => ({ top: 200, bottom: 220 }),
    querySelector: (selector) => selector.startsWith("[role=") ? map : selector.startsWith("a[") ? mapsLink : null,
  };
  const mapsLink = { href: "", setAttribute(name, value) { this[name] = value; } };
  const makeFrame = () => ({
    dataset: {},
    style: {},
    attributes: mapFrameAttributes,
    setAttribute(name, value) { this.attributes[name] = value; },
  });
  const document = {
    body,
    readyState: "complete",
    querySelectorAll: () => [locationFrame, closingHeading, thingsToKnow],
    createElement: (tag) => tag === "iframe" ? makeFrame() : makeElement(tag),
    getElementById: (id) => id === "srw-closing-message" ? body.closingSection : null,
    addEventListener: () => {},
  };
  const self = {
    __WEDDING_EVENTS__: [{
      name: "Wedding",
      city: "Kamote",
      venueName: "M10 Geomatrix Silver Crest",
      venueAddress: "Kamote",
      lat: "19.2183",
      lng: "72.9781",
    }],
    __WEDDING_CLOSING__: "With love, we look forward to celebrating with you.",
  };

  runInNewContext(BUILD.weddingEventsScript(), {
    self,
    document,
    window: { addEventListener: () => {} },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    Date,
  });

  assert.equal(locationButtons.style.display, "none");
  assert.equal(venueCard.children[0].textContent, "M10 Geomatrix Silver Crest");
  assert.equal(venueCard.children[1].textContent, "Kamote");
  assert.equal(mapAttributes.role, "region");
  assert.equal(mapAttributes["aria-label"], "Map showing M10 Geomatrix Silver Crest");
  assert.match(mapsLink.href, /query=19\.2183%2C72\.9781/);
  assert.equal(map.frame.title, "Map showing M10 Geomatrix Silver Crest");
  assert.match(map.frame.src, /maps\?q=19\.2183%2C72\.9781&output=embed/);
  assert.equal(map.frame.attributes.loading, "lazy");
  assert.equal(map.frame.style.zIndex, "1000");
  assert.equal(closingHeading.style.width, "min(90vw, 42rem)");
  assert.equal(closingHeading.style.maxWidth, "calc(100vw - 32px)");
  assert.equal(closingCopy.textContent, "With love, we look forward to celebrating with you.");
  assert.equal(closingCopy.style.whiteSpace, "normal");
  assert.equal(closingCopy.style.overflowWrap, "anywhere");
  assert.equal(locationFrame.style.translate, "0 6px");
  assert.equal(thingsToKnow.style.translate, "none");
  self.__WD_APPLY__([{
    name: "Wedding",
    city: "New City",
    venueName: "Updated Venue",
    venueAddress: "Updated Street",
    lat: "20",
    lng: "73",
  }]);
  assert.equal(venueCard.children[0].textContent, "Updated Venue");
  assert.equal(venueCard.children[1].textContent, "Updated Street, New City");
  assert.match(mapsLink.href, /query=20%2C73/);
  assert.match(map.frame.src, /maps\?q=20%2C73&output=embed/);
});

test("placeholder invitation closing copy stays within the mobile viewport", () => {
  const template = { id: "laavan" };
  const source = fs.readFileSync(path.join(__dirname, "..", "templates", "laavan", "index.html"), "utf8");
  const { html } = BUILD.buildPlaceholderPage({
    slug: "preview-test",
    bride: { firstName: "Aarohi", fullName: "Aarohi Sharma" },
    groom: { firstName: "Vihaan", fullName: "Vihaan Mehta" },
    invitation: { closing: "With love, we look forward to celebrating with you." },
    events: [{
      name: "Wedding",
      venueName: "Garden Pavilion",
      venueAddress: "Cubbon Road",
      city: "Bengaluru, Karnataka",
      lat: "12.9716",
      lng: "77.5946",
    }],
    images: {},
  }, source, template);

  assert.match(html, /id="srw-invitation-closing-fix"/);
  assert.match(html, /white-space:normal!important;overflow-wrap:anywhere/);
  assert.match(html, /max-width:calc\(100vw - 32px\)/);
  assert.match(html, /With love, we look forward to celebrating with you\./);
  assert.match(html, /maps\.google\.com\/maps\?q=12\.9716%2C77\.5946&amp;z=15&amp;output=embed/);
});

test("demo dates stay in the future and fall on a Saturday", () => {
  const now = new Date("2026-11-26T10:00:00.000Z");
  const wedding = BUILD.nextDemoWeddingDate(now);
  assert.ok(wedding > now);
  assert.equal(wedding.getUTCDay(), 6);
  assert.equal(wedding.toISOString().slice(11), "12:30:00.000Z");
  assert.equal(BUILD.formatDemoDate(new Date("2027-03-13T12:30:00.000Z")), "13th Mar 2027");
});

test("generated templates lazy-load images without overriding explicit settings", () => {
  const html = '<img src="hero.webp"><img loading="eager" src="logo.webp">';
  assert.equal(
    BUILD.deferImageLoading(html),
    '<img loading="lazy" src="hero.webp"><img loading="eager" src="logo.webp">'
  );
});

test("builder restores the correct create or update action after preview errors", () => {
  const html = BUILD.buildBuilderPage(BUILD.discoverTemplates());
  assert.match(
    html,
    /btn\.textContent = previewButtonLabel\(\);/
  );
  assert.match(html, /\.hidden\s*\{\s*display:\s*none\s*!important\s*\}/);
});

test("builder styles its controls and shows an active saved preview", () => {
  const html = BUILD.buildBuilderPage(BUILD.discoverTemplates());
  assert.match(html, /\.topbar\s*\{/);
  assert.match(html, /body\s*\{[^}]*font-family:/);
  assert.match(html, /\.field label, \.ev-row label/);
  assert.match(html, /@media \(max-width: 800px\)/);
  assert.match(html, /frame\.hidden = false/);
  assert.match(html, /frame\.src = frameUrl/);
});

test("builder keeps drafts local and offers an explicit start-over action", () => {
  const html = BUILD.buildBuilderPage(BUILD.discoverTemplates());
  assert.match(html, /localStorage\.setItem\(draftKey, JSON\.stringify\(state\)\)/);
  assert.match(html, /previewExpiresAt: ""/);
  assert.match(html, /id="startOverBtn"/);
  assert.match(html, /This clears the saved details and photos from this browser/);
  assert.match(html, /Unlimited watermarked preview views for 24 hours/);
  assert.doesNotMatch(html, /3 free watermarked previews|three free opens per browser|3 free opens per browser/);
});

test("legacy Framer bundles normalize their misencoded punctuation", () => {
  assert.equal(BUILD.normalizeFramerText("Wedding â€” details; We Canâ€™t wait"), "Wedding — details; We Can’t wait");
});
