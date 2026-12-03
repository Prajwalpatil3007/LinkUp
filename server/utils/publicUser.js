export function publicUser(user) {
  if (!user) return null;
  const result = user.toObject ? user.toObject() : { ...user };
  delete result.password;
  delete result.firebaseUid;
  delete result.emailCanonical;
  delete result.resetPasswordToken;
  delete result.resetPasswordExpires;
  return result;
}
