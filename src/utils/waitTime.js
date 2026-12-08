export const formatWaitMinutes = (minutes) => {
  if (minutes == null || minutes === '' || !Number.isFinite(Number(minutes))) return '--';
  const value = Math.max(0, Math.ceil(Number(minutes)));
  if (value < 60) return `${value} min`;
  const hours = Math.floor(value / 60);
  const remainingMinutes = value % 60;
  return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
};
