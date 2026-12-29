const lib = require("./_lib");

module.exports = {
  name: "admin-tools",
  category: "admin",
  path: "/api/admin/tools",
  method: "GET",
  description: "Admin only: the on/off state of every endpoint.",
  parameters: [],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const tools = await lib.listTools();
      return res.status(200).json({ success: true, tools });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
