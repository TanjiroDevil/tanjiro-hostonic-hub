const lib = require("./_lib");

module.exports = {
  name: "admin-toggle-user",
  category: "admin",
  path: "/api/admin/users/toggle-admin",
  method: "POST",
  description: "Admin only: set the isAdmin flag on a user, creating the profile document if the account has none.",
  parameters: [
    { name: "uid", required: true, description: "The user id to update." },
    { name: "isAdmin", required: true, description: "true to mark the user as admin, false to clear it." },
  ],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const body = await lib.readJsonBody(req);
      const result = await lib.setUserAdmin(body.uid, body.isAdmin === true);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
