## MODIFIED Requirements

### Requirement: The intake route accepts deliveries up to 10 MB

The API SHALL accept a JSON body of up to 10 MB at `POST /health-connect/deliveries`, and SHALL answer a larger one `413`. Every route other than this one and `POST /health-connect/records` SHALL keep refusing a JSON body over 100 kB with `413`.

#### Scenario: A large delivery reaches the intake route

- **WHEN** a signed-in user posts a valid delivery of 2 MB
- **THEN** the response has status `204`

#### Scenario: A delivery over 10 MB is refused

- **WHEN** a body of 11 MB is posted to the intake route
- **THEN** the response has status `413`

#### Scenario: Other routes keep their limit

- **WHEN** a JSON body of 2 MB is posted to `POST /auth/google`
- **THEN** the response has status `413`
