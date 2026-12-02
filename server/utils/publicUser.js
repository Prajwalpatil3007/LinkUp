export function publicUser(user) {
  if (!user) return null;
  const result = user.toObject ? user.toObject() : { ...user };
  delete result.password;
  delete result.resetPasswordToken;
  delete result.resetPasswordExpires;
  return result;
}
