// Pick who walks over. A stranger who has not spoken yet wins when they are close enough to reach.
export function preferUnspoken(candidates, distanceOf, hasSpoken, reach = 24) {
  let nearest = null;
  let nearestDistance = Infinity;
  let quiet = null;
  let quietDistance = Infinity;
  for (const candidate of candidates) {
    const distance = distanceOf(candidate);
    if (!(distance >= 0)) continue;
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
    if (!hasSpoken(candidate) && distance <= reach && distance < quietDistance) {
      quiet = candidate;
      quietDistance = distance;
    }
  }
  return quiet ?? nearest;
}
