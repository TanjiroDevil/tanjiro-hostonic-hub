const lib = require("./_lib");

module.exports = {
  name: "admin-delete-user",
  category: "admin",
  path: "/api/admin/users/delete",
  method: "POST",
  description:
    "Admin only: delete an account and its profile. Needs the account email sent back as confirmation; the admin account cannot be deleted.",
  parameters: [
    { name: "uid", required: true, description: "The user id to delete." },
    {
      name: "confirmEmail",
      required: true,
      description: "The account email, typed again as confirmation of the deletion.",
    },
  ],
  handler: async (req, res) => {
    try {
      await lib.verifyAdmin(req);
      const body = await lib.readJsonBody(req);
      const result = await lib.deleteUser(body.uid, body.confirmEmail);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return lib.sendError(res, err);
    }
  },
};
