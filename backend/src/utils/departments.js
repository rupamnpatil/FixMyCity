const CATEGORY_DEPARTMENT = Object.freeze({
  pothole: 'Roads',
  streetlight: 'Electrical',
  water: 'Water',
  drainage: 'Drainage',
  sanitation: 'Sanitation',
  tree: 'Parks and Trees',
  traffic_signal: 'Traffic Signals',
  stray_animals: 'Animal Services',
  vandalism: 'Public Property',
  other: 'General',
});

const DEPARTMENTS = Object.freeze(Object.values(CATEGORY_DEPARTMENT));
const EXISTING_COVERAGE = Object.freeze({ drainage: 'Water', tree: 'Sanitation', traffic_signal: 'Electrical' });

function departmentPriority(category) {
  if (!category) return [];
  const department = Object.hasOwn(CATEGORY_DEPARTMENT, category) ? CATEGORY_DEPARTMENT[category] : 'General';
  const previous = Object.hasOwn(EXISTING_COVERAGE, category) ? EXISTING_COVERAGE[category] : null;
  return department === 'General' ? ['General'] : [department, ...(previous ? [previous] : []), 'General'];
}

module.exports = { CATEGORY_DEPARTMENT, DEPARTMENTS, departmentPriority };
