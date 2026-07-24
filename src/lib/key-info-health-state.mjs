export function resolveKeyInfoHealthState(extractions = []) {
  const pending = extractions.find((item) => item?.status === "pending" || item?.status === "needs_review");
  if (pending) {
    return {
      reviewStatus: pending.status,
      activeSuggestionResultJson: pending.resultJson || null,
      confirmedResultJson: extractions.find((item) => item?.status === "confirmed")?.resultJson || null,
    };
  }

  const confirmed = extractions.find((item) => item?.status === "confirmed");
  return {
    reviewStatus: confirmed ? "confirmed" : null,
    activeSuggestionResultJson: null,
    confirmedResultJson: confirmed?.resultJson || null,
  };
}
