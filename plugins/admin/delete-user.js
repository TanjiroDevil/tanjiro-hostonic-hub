const lib = require("./_lib");

module.exports = {
  name: "admin-delete-user",
  category: "admin",
  path: "/api/admin/users/delete",
  method: "POST",
  description: "Admin only: delete a user document from Firestore.",
  parameters: [{ name: "uid", required: true, description: "The user id to delete." }],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const body = await lib.readJsonBody(req);
      const result = await lib.deleteUser(body.uid);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
