function formatDrawOdds(probability) {
  if (!probability) return "";
  const percentages = probability.map(value => {
    if (value > 0 && value < 0.005) return "<1%";
    if (value < 1 && value >= 0.995) return ">99%";
    return `${Math.round(value * 100)}%`;
  });
  return [...new Set(percentages)].join("–");
}
