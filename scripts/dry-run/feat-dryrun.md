# SRS — feat-dryrun: Newsletter signup

> Dry-run fixture. Written by hand in the shape the SRS Agent must produce, so `scripts/dry-run.js` can walk the gates without a model.

## featureOverview

**Goals**
- A visitor can subscribe to the monthly newsletter from the landing page.

**Non-goals**
- Unsubscribe flow, double opt-in, preference center.

## userStories

| id | role | want | soThat |
|----|------|------|--------|
| US-01 | visitor | to submit my email address | I receive the monthly newsletter |
| US-02 | visitor | to see why my signup failed | I can correct it and retry |

## acceptanceCriteria

### AC-01 — successful signup (story: US-01, confidence: HIGH)
- Given the signup form is empty
- When the visitor submits "ana@example.com"
- Then a POST to /api/newsletter is sent with that address
- And the text "You're subscribed" is shown within the form

### AC-02 — invalid address (story: US-02, confidence: HIGH)
- Given the signup form is empty
- When the visitor submits "not-an-email"
- Then no request is sent
- And the field shows the error "Enter a valid email address" with aria-invalid="true"

### AC-03 — server rejects (story: US-02, confidence: MED)
- Given the API answers 422
- When the visitor submits a valid address
- Then the message "We couldn't subscribe this address. Try again." is shown
- And the submit button is enabled again

## riskRegister

| id | risk | likelihood | impact | mitigation |
|----|------|-----------|--------|------------|
| R-01 | Bots flood the endpoint | MED | MED | Rate limit on the API, honeypot field |
| R-02 | API contract differs from the SRS | LOW | MED | Typed client + contract test against a mock |

## successMetrics

| metric | baseline | target | measure-by |
|--------|----------|--------|------------|
| Signups per week | 0 | 50 | analytics event `newsletter_signup` after 4 weeks |

## scopeBoundary

- In: signup form, client validation, success and error states
- Out: unsubscribe, double opt-in, preference center

## uxFlows

Signup form: idle → submitting → success | error (invalid) | error (server) → idle on edit.

## componentMap

| screen | component | decision |
|--------|-----------|----------|
| Landing | `NewsletterSignupComponent` | create |
| Landing | `ButtonComponent` | reuse |

## accessibilityReqs

- Input has a visible label "Email address" bound with `for`/`id`.
- Errors are announced with `aria-live="polite"` and the input gets `aria-invalid="true"`.
- The form is fully operable with the keyboard; focus returns to the input after an error.

## riskTags

- risk:low

## openQuestions

- None.

## Self-critique log

- AC-01: replaced "works" with an observable request and message.
- AC-03: confidence MED until the API team confirms the 422 body.
