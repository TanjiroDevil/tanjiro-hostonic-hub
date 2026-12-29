const lib = require("./_lib");

module.exports = {
  name: "admin-list-users",
  category: "admin",
  path: "/api/admin/users",
  method: "GET",
  description: "Admin only: list the users stored in Firestore.",
  parameters: [],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const users = await lib.listUsers();
      return res.status(200).json({ success: true, total: users.length, users });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
