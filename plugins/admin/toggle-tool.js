const lib = require("./_lib");

module.exports = {
  name: "admin-toggle-tool",
  category: "admin",
  path: "/api/admin/tools/toggle",
  method: "POST",
  description: "Admin only: turn one endpoint on or off for everyone.",
  parameters: [
    { name: "id", required: true, description: "The endpoint path, for example /api/ai/gemini." },
    { name: "enabled", required: true, description: "true to allow the endpoint, false to answer 403." },
  ],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const body = await lib.readJsonBody(req);
      const id = String(body.id || "").trim();
      if (!id.startsWith("/api/")) {
        return res.status(400).json({ success: false, error: "BAD_ID", message: "id must be an endpoint path such as /api/ai/gemini." });
      }
      if (id.startsWith("/api/admin/")) {
        return res.status(400).json({ success: false, error: "BAD_ID", message: "Admin endpoints cannot be switched off." });
      }
      const result = await lib.setToolEnabled(id, body.enabled !== false);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
