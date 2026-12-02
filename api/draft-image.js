const DRAFTS = require("../lib/preview-drafts");
const IMAGES = require("../lib/draft-images");

// GET /api/draft-image/<token>/<slot>-<hash>.jpg (rewritten to ?token=&file=)
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).end("Method not allowed");
    return;
  }
  const ref = IMAGES.parseImagePath(["draft-image", String(req.query.token || ""), String(req.query.file || "")]);
  if (!ref) {
    res.setHeader("Cache-Control", "no-store");
    res.status(404).end();
    return;
  }
  try {
    const draft = await DRAFTS.getDraft(ref.token);
    const img = draft && draft.draft_data ? IMAGES.decodeSlot(draft.draft_data, ref.slot) : null;
    if (!img) {
      res.setHeader("Cache-Control", "no-store");
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", img.mime);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Robots-Tag", "noindex");
    res.status(200).send(img.bytes);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    res.status(503).end();
  }
};
