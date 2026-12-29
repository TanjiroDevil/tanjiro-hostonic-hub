const lib = require("./_lib");

module.exports = {
  name: "admin-list-users",
  category: "admin",
  path: "/api/admin/users",
  method: "GET",
  description:
    "Admin only: every account in Firebase Authentication, merged with its Firestore profile (role, admin flag).",
  parameters: [],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const result = await lib.listUsers();
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
