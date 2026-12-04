/**
 * Paid-preview publishing for Cloudflare Workers (port of lib/publish-preview.js).
 */
import { Buffer } from "node:buffer";
import { sbSelect, sbInsert, sbUpdate, sbUploadImage, sbRemoveImage } from "./supabase.mjs";
import { getDraft, getVerifiedPayment, updatePublishedDraft } from "./drafts.mjs";

const IMAGE_SLOTS = ["hero", "bridePhoto", "groomPhoto", "portrait", "gallery1", "gallery2", "gallery3", "gallery4", "gallery5", "gallery6"];
const MIME_EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

function safeSlug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "couple";
}

async function saveImage(env, dataUrl, slug, slot) {
  if (!dataUrl) return null;
  if (/^https:\/\//i.test(dataUrl)) return dataUrl;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error(`The ${slot} image is invalid.`);
  const ext = MIME_EXT[match[1]];
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 2.5 * 1024 * 1024) throw new Error(`The ${slot} image is too large.`);
  return sbUploadImage(env, `couples/${slug}/${slot}${ext}`, buffer, match[1]);
}

export async function publishPreview(env, token) {
  const draft = await getDraft(env, token);
  if (!draft) {
    const error = new Error("Preview not found or expired.");
    error.status = 404;
    throw error;
  }
  if (draft.status === "published" && draft.couple_slug) return { slug: draft.couple_slug };
  if (draft.status !== "paid") {
    const error = new Error("Verified payment is required before publishing.");
    error.status = 402;
    throw error;
  }
  const payment = await getVerifiedPayment(env, draft);
  if (!payment) {
    const error = new Error("Payment verification is still processing. Please retry in a moment.");
    error.status = 409;
    throw error;
  }
  if (!draft.draft_data) {
    const error = new Error("The paid preview data is unavailable. Contact support.");
    error.status = 500;
    throw error;
  }

  const { json: alreadyPublished } = await sbSelect(env, "couples", {
    select: "slug",
    eq: { payment_ref: payment.payment_id },
    limit: 1,
  });
  if (alreadyPublished && alreadyPublished[0]) {
    await updatePublishedDraft(env, draft, alreadyPublished[0].slug);
    return { slug: alreadyPublished[0].slug };
  }

  const bride = draft.draft_data.bride || {};
  const groom = draft.draft_data.groom || {};
  const baseSlug = safeSlug((groom.firstName || "Groom") + "-" + (bride.firstName || "Bride"));
  // only slugs that can collide (base, base-2, base-3 …) — not the whole table
  const { json: rows } = await sbSelect(env, "couples", { select: "slug", filters: { slug: `like.${baseSlug}*` } });
  const taken = new Set((rows || []).map((row) => String(row.slug).toLowerCase()));
  let slug = baseSlug;
  for (let suffix = 2; taken.has(slug.toLowerCase()); suffix++) slug = `${baseSlug}-${suffix}`;

  const sourceImages = draft.draft_data.images || {};
  const images = {};
  const uploadedPaths = [];
  // carry the customer's contact number over from the draft's lead record
  let contact = "";
  try {
    const { json: leadRows } = await sbSelect(env, "leads", { select: "phone", eq: { id: draft.lead_id }, limit: 1 });
    contact = String((leadRows && leadRows[0] && leadRows[0].phone) || "").replace(/\D/g, "").slice(0, 15);
  } catch { /* non-fatal — publish must not depend on this */ }
  try {
    for (const slot of IMAGE_SLOTS) {
      const url = await saveImage(env, sourceImages[slot], slug, slot);
      images[slot] = url;
      if (url && !/^https:\/\//i.test(sourceImages[slot] || "")) {
        const ext = MIME_EXT[(String(sourceImages[slot]).match(/^data:(image\/(?:jpeg|png|webp));/) || [])[1]];
        uploadedPaths.push(`couples/${slug}/${slot}${ext}`);
      }
    }

    const coupleData = {
      bride,
      groom,
      invitation: draft.draft_data.invitation || {},
      events: draft.draft_data.events || [],
      countdownTarget: draft.draft_data.countdownTarget || "",
      whatsapp: draft.draft_data.whatsapp || {},
      gallery: IMAGE_SLOTS.slice(4).map((slot) => images[slot]),
      images: {
        hero: images.hero,
        bridePhoto: images.bridePhoto,
        groomPhoto: images.groomPhoto,
        portrait: images.portrait,
      },
      thingsToKnow: [
        { key: "weather", title: "Weather", text: "" },
        { key: "staff", title: "Staff", text: "" },
        { key: "parking", title: "Parking", text: "" },
      ],
    };
    const now = new Date().toISOString();
    const row = {
      slug,
      template: draft.template_id,
      title: `${bride.firstName || "Bride"} & ${groom.firstName || "Groom"} | Wedding Invitation`,
      meta_description: `Join us to celebrate the wedding of ${bride.firstName || "Bride"} & ${groom.firstName || "Groom"}.`,
      source: "public",
      demo: false,
      active: true,
      payment_status: "paid",
      payment_ref: payment.payment_id,
      paid_at: now,
      contact,
      data: coupleData,
      created_at: now,
      updated_at: now,
    };
    const inserted = await sbInsert(env, "couples", row, { onConflict: "slug" });
    const couple = inserted.json && inserted.json[0];
    if (!couple) {
      const { json: existing } = await sbSelect(env, "couples", { select: "slug,payment_ref", eq: { payment_ref: payment.payment_id }, limit: 1 });
      if (!existing || !existing[0]) throw new Error("Could not publish the paid wedding website.");
      slug = existing[0].slug;
    } else {
      slug = couple.slug || slug;
    }
    await sbUpdate(env, "orders", { order_id: payment.order_id }, { couple_slug: slug });
    await updatePublishedDraft(env, draft, slug);
    return { slug };
  } catch (error) {
    const cleanupResults = await Promise.all(uploadedPaths.map(async (objectPath) => {
      try { await sbRemoveImage(env, objectPath); return null; }
      catch (cleanupError) { return cleanupError; }
    }));
    const cleanupError = cleanupResults.find(Boolean);
    if (cleanupError) error.message += ` (Also failed to remove a temporary image: ${cleanupError.message})`;
    throw error;
  }
}
