const INVALID_CREDENTIALS_MESSAGE = "Invalid username or password.";
const SIGN_IN_FAILED_MESSAGE = "We couldn't sign you in. Please try again.";

function extractConvexMessage(message: string) {
  const uncaughtMarker = "Uncaught Error:";
  const calledByClientMarker = "Called by client";

  const uncaughtIndex = message.indexOf(uncaughtMarker);
  if (uncaughtIndex >= 0) {
    const start = uncaughtIndex + uncaughtMarker.length;
    const calledByClientIndex = message.indexOf(calledByClientMarker, start);
    const rawMessage = message.slice(
      start,
      calledByClientIndex >= 0 ? calledByClientIndex : undefined,
    );
    return rawMessage.trim();
  }

  return message.trim();
}

export function getAuthErrorMessage(error: unknown) {
  if (!(error instanceof Error) || !error.message) {
    return SIGN_IN_FAILED_MESSAGE;
  }

  const message = extractConvexMessage(error.message);

  if (!message || message === "InvalidAccountId" || message === "InvalidSecret") {
    return INVALID_CREDENTIALS_MESSAGE;
  }

  if (message === "TooManyFailedAttempts") {
    return "Too many failed sign-in attempts. Please try again later.";
  }

  if (message.startsWith("Missing ")) {
    return "Enter both your username and password.";
  }

  if (message === "This portal is for administrators only.") {
    return "Use an administrator account to sign in here.";
  }

  if (message === "This account is not active.") {
    return "Your account is inactive. Contact your administrator.";
  }

  return message;
}
