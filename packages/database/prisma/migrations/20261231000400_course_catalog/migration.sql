-- Course Enquiry CRM: the standard course list and the "Other" enquiry source. Adds only; existing courses and sources are kept.
INSERT INTO services (id, organization_id, name, unit_price, is_active, duration, mode, description, eligibility, batches, created_at, updated_at)
SELECT gen_random_uuid(), o.id, c.name, c.fee, true, c.duration, c.mode, c.description, 'Any degree or diploma; final-year students may apply.', ARRAY['MORNING','EVENING','WEEKEND'], now(), now()
FROM organizations o CROSS JOIN (VALUES
  ('Python Full Stack', 45000, '6 months', 'HYBRID', 'Python, Django, React and databases, with a live project'),
  ('Java Full Stack', 45000, '6 months', 'HYBRID', 'Core Java, Spring Boot, React and databases, with a live project'),
  ('MERN Stack', 40000, '5 months', 'HYBRID', 'MongoDB, Express, React and Node.js'),
  ('Data Science', 55000, '6 months', 'HYBRID', 'Python, statistics, machine learning and dashboards'),
  ('Artificial Intelligence', 60000, '6 months', 'HYBRID', 'Machine learning, deep learning and generative AI'),
  ('Cyber Security', 50000, '5 months', 'HYBRID', 'Networks, ethical hacking and security operations'),
  ('AWS Cloud', 35000, '3 months', 'ONLINE', 'AWS services, deployment and DevOps basics'),
  ('Digital Marketing', 25000, '3 months', 'HYBRID', 'SEO, social media, ads and analytics'),
  ('Software Testing', 20000, '3 months', 'CLASSROOM', 'Manual and automation testing')
) AS c(name, fee, duration, mode, description)
WHERE NOT EXISTS (SELECT 1 FROM services s WHERE s.organization_id = o.id AND lower(s.name) = lower(c.name))
ON CONFLICT (organization_id, name) DO NOTHING;

INSERT INTO lead_sources (id, organization_id, key, name, created_at, updated_at)
SELECT gen_random_uuid(), o.id, 'other', 'Other', now(), now() FROM organizations o
ON CONFLICT (organization_id, key) DO NOTHING;
