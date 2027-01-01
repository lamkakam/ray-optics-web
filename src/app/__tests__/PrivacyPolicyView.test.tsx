import { render, screen } from "@testing-library/react";
import PrivacyPolicyPage from "@/app/privacy-policy/page";

describe("PrivacyPolicyPage", () => {
  it("renders heading 'Privacy Policy'", () => {
    render(<PrivacyPolicyPage />);
    expect(
      screen.getByRole("heading", { name: "Privacy Policy" }),
    ).toBeInTheDocument();
  });

  it("mentions jsdelivr CDN", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.getByText(/cdn\.jsdelivr\.net/i)).toBeInTheDocument();
  });

  it("does not list hosts that the app no longer contacts", () => {
    render(<PrivacyPolicyPage />);
    expect(screen.queryByText(/pythonhosted/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pypi/i)).not.toBeInTheDocument();
  });
});
