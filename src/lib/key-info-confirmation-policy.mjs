export function selectConfirmedKeyInfoInput(userKeyInfo, generatedKeyInfo, field) {
  const fromUser = Object.prototype.hasOwnProperty.call(userKeyInfo ?? {}, field);
  return {
    value: fromUser ? userKeyInfo[field] : generatedKeyInfo?.[field],
    fromUser,
  };
}
