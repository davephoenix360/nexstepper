/**
 * Pure predicates used by the chat stream to decide whether a successful
 * tool result needs an ATS recompute.
 *
 * The route must not infer this from the tool call: a model can emit an
 * `editResume` call that matches nothing, fails validation, or is rejected
 * after an ownership check. Only the tool result tells us whether the resume
 * actually changed.
 */

interface ToolSuccess {
  ok?: unknown;
}

/**
 * True when an `editResume` call contains at least one surgical bullet edit.
 *
 * Kept as the narrow predicate for callers that specifically care about
 * bullets; the route uses the broader measured-leaf predicate below.
 */
export function editResumeHasReplaceWorkHighlight(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;
  const operations = (input as { replaceWorkHighlight?: unknown }).replaceWorkHighlight;
  return Array.isArray(operations) && operations.length > 0;
}

function isNonEmptyStringArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.some((item) => typeof item === 'string' && item.trim().length > 0)
  );
}

/**
 * True when an `editResume` call changes a leaf the ATS score actually reads.
 *
 * Contact-only `setBasics` (email, phone, location) is deliberately excluded:
 * recomputing a paid hybrid score for it would spend credits for a number
 * that cannot move. Empty `addSkills` / `addProject` lists are excluded for
 * the same reason — a no-op write must not look like a score mutation.
 */
export function editResumeHasMeasuredLeafEdit(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false;

  const args = input as {
    replaceWorkHighlight?: unknown;
    setBasics?: unknown;
    addSkills?: unknown;
    addProject?: unknown;
  };

  if (Array.isArray(args.replaceWorkHighlight) && args.replaceWorkHighlight.length > 0) {
    return true;
  }

  if (args.setBasics && typeof args.setBasics === 'object') {
    const basics = args.setBasics as { summary?: unknown; headline?: unknown };
    if (typeof basics.summary === 'string' || typeof basics.headline === 'string') {
      return true;
    }
  }

  if (Array.isArray(args.addSkills) && args.addSkills.length > 0) {
    const hasKeywords = args.addSkills.some((entry) => {
      if (!entry || typeof entry !== 'object') return false;
      return isNonEmptyStringArray((entry as { keywords?: unknown }).keywords);
    });
    if (hasKeywords) return true;
  }

  if (Array.isArray(args.addProject) && args.addProject.length > 0) {
    return true;
  }

  return false;
}

/**
 * True when a tool result reports success.
 *
 * AI SDK versions have emitted both the direct tool return value and a
 * `{ type: 'json', value }` wrapper, so accept either shape. A JSON-string
 * result is also handled defensively because tool results round-trip through
 * Postgres JSONB and older rows may be stored as strings.
 */
export function toolResultSucceeded(output: unknown): boolean {
  let value = output;

  if (value && typeof value === 'object' && 'type' in value && 'value' in value) {
    value = (value as { value: unknown }).value;
  }
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return false;
    }
  }

  return Boolean(
    value && typeof value === 'object' && (value as ToolSuccess).ok === true
  );
}
