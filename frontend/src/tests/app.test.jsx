import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import LandingPage from '../pages/LandingPage';
import AuthPage from '../pages/AuthPage';
import MarketplacePage from '../pages/MarketplacePage';
import NgoDirectoryPage from '../pages/NgoDirectoryPage';
import AssistantPage from '../pages/AssistantPage';
import AddDonationPage from '../pages/AddDonationPage';
import SmartMatchesPage from '../pages/SmartMatchesPage';
import PostNeedPage from '../pages/PostNeedPage';
import BeneficiaryDashboardPage from '../pages/BeneficiaryDashboardPage';
import MoneyDonationPage from '../pages/MoneyDonationPage';
import DonateMoneyPage from '../pages/DonateMoneyPage';

function renderWithProviders(ui, { route = '/' } = {}) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ToastProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe('NEEDNEST Frontend UI Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/api/public/overview')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                stats: {
                  totalListings: 6,
                  availableListings: 6,
                  completedHandovers: 4,
                  verifiedNgosCount: 2,
                  totalUsers: 9,
                  communitiesHelped: 3,
                },
                featuredListings: [],
                verifiedNgos: [],
                recentCompleted: [],
              })
            ),
        });
      }
      if (String(url).includes('/api/listings')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                listings: [
                  {
                    id: 'list-1',
                    title: 'Demo Winter Blankets',
                    description: 'Warm clean fleece blankets',
                    categorySlug: 'clothing',
                    condition: 'Good',
                    quantityTotal: 5,
                    quantityAvailable: 5,
                    unit: 'pieces',
                    locationCity: 'Bengaluru',
                    locationArea: 'Indiranagar',
                    status: 'AVAILABLE',
                    isDemo: true,
                    createdAt: new Date().toISOString(),
                    images: [],
                  },
                ],
                pagination: { page: 1, totalPages: 1, total: 1 },
              })
            ),
        });
      }
      if (String(url).includes('/api/ngos')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                ngos: [
                  {
                    id: 'ngo-1',
                    name: 'Community Care Collective (Demo NGO)',
                    description: 'Supporting urban shelters',
                    city: 'Bengaluru',
                    areasServed: ['Indiranagar'],
                    acceptedCategories: ['food', 'clothing'],
                    email: 'care@neednest.example',
                    phone: '+91-80-4000-0101',
                    isVerified: true,
                    isDemo: true,
                    impactStats: { completedCollections: 3 },
                  },
                ],
              })
            ),
        });
      }
      if (String(url).includes('/api/matches')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                matches: [
                  {
                    id: 'm-1',
                    score: 94,
                    reasons: ['Exact category match (clothing).', 'Located in Bengaluru.'],
                    warnings: [],
                    breakdown: { category: 30, semantic: 18, location: 15, quantity: 15, condition: 10, urgency: 6 },
                    status: 'SUGGESTED',
                    need: {
                      id: 'n-1',
                      title: 'Winter Jackets for Shelter',
                      categorySlug: 'clothing',
                      urgency: 'HIGH',
                      quantityRequired: 25,
                      quantityCommitted: 10,
                      quantityFulfilled: 0,
                      unit: 'pieces',
                      locationCity: 'Bengaluru',
                      locationArea: 'Koramangala',
                      ngo: { id: 'ngo-1', name: 'Community Care Collective', isVerified: true },
                    },
                    listing: {
                      id: 'list-1',
                      title: 'Warm Fleece Jackets',
                      categorySlug: 'clothing',
                      quantityAvailable: 10,
                      unit: 'pieces',
                      locationCity: 'Bengaluru',
                      locationArea: 'Koramangala',
                    },
                  },
                ],
              })
            ),
        });
      }
      if (String(url).includes('/api/needs')) {
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(JSON.stringify({ needs: [] })),
        });
      }
      if (String(url).includes('/api/ai/status')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                provider: { label: 'Local Rules + Gemini Fallback' },
              })
            ),
        });
      }
      if (String(url).includes('/api/public/analytics')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                totals: { totalMealsRescued: 45, totalBeneficiariesHelped: 18, totalActiveDonors: 6 },
              })
            ),
        });
      }
      if (String(url).includes('/api/beneficiaries/dashboard')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                stats: { totalRequests: 1, pendingCount: 1, activeCount: 0, fulfilledCount: 0 },
                requests: [
                  {
                    id: 'ben-req-1',
                    categorySlug: 'winter',
                    title: 'Winter Blankets for Elderly Parents',
                    quantity: 3,
                    unit: 'blankets',
                    description: 'Need warm blankets for winter.',
                    locationCity: 'Bengaluru',
                    locationArea: 'Indiranagar',
                    urgency: 'HIGH',
                    status: 'PENDING_VERIFICATION',
                  },
                ],
                matchingDonations: [],
                notifications: [],
              })
            ),
        });
      }
      if (String(url).includes('/api/payments/upi/config')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                receiverName: 'Varun',
                receiverUpiId: 'va.run@ptyes',
                paymentMethod: 'Google Pay / UPI',
                currency: 'INR',
                paymentType: 'Direct UPI Payment',
                referenceQrPath: '/payment/neednest-upi-qr.jpg',
              })
            ),
        });
      }
      if (String(url).includes('/api/payments/config')) {
        return Promise.resolve({
          ok: true,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                liveConfigured: false,
                keyId: 'rzp_test_neednest_sandbox',
                mode: 'razorpay-sandbox-test-mode',
              })
            ),
        });
      }
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    });
  });

  it('renders LandingPage with headline, supporting text, CTAs, interactive sections, and DB stats', async () => {
    renderWithProviders(<LandingPage />);
    expect(screen.getByRole('heading', { name: /Give More\. Waste Less\./i })).toBeInTheDocument();
    expect(screen.getByText(/What you don't need could be everything to someone else\./i)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Explore Donations/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Start Donating/i }).length).toBeGreaterThan(0);
    expect(screen.getByText(/Give Back Calculator/i)).toBeInTheDocument();
    expect(screen.getByText(/Impact Journey/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText('6').length).toBeGreaterThan(0);
    });
  });

  it('renders AuthPage with login/register controls and clearly labelled demo accounts', () => {
    renderWithProviders(<AuthPage />);
    expect(screen.getByText(/Welcome back to NEEDNEST/i)).toBeInTheDocument();
    expect(screen.getByText(/Demo Accounts \(Clearly Labelled\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Demo Donor/i)).toBeInTheDocument();
    expect(screen.getByText(/Demo Admin/i)).toBeInTheDocument();
  });

  it('renders MarketplacePage with category pills, sort options, and donation preview modal', async () => {
    renderWithProviders(<MarketplacePage mode="all" />);
    await waitFor(() => {
      expect(screen.getByText('Demo Winter Blankets')).toBeInTheDocument();
    });
    expect(screen.getByText(/Explore All Donations/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Sort listings/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByRole('dialog', { name: /Donation Preview/i })).toBeInTheDocument();
  });

  it('renders NgoDirectoryPage with verified NGO cards', async () => {
    renderWithProviders(<NgoDirectoryPage />);
    await waitFor(() => {
      expect(screen.getByText('Community Care Collective (Demo NGO)')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /View Profile/i })).toBeInTheDocument();
  });

  it('renders AssistantPage with suggested prompts', async () => {
    renderWithProviders(<AssistantPage />);
    expect(screen.getByText(/Which NGO needs my items\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Is my food donation suitable\?/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Local Rules \+ Gemini Fallback/i)).toBeInTheDocument();
    });
  });

  it('renders AddDonationPage 5-step wizard and validates transitions', async () => {
    renderWithProviders(<AddDonationPage />);
    expect(screen.getByText(/Step 1 of 5: Category/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    await waitFor(() => {
      expect(screen.getByText(/Step 2 of 5: Item Details/i)).toBeInTheDocument();
    });
  });

  it('renders SmartMatchesPage with explainable match cards', async () => {
    renderWithProviders(<SmartMatchesPage />);
    await waitFor(() => {
      expect(screen.getByText('94% Match')).toBeInTheDocument();
    });
    expect(screen.getByText('Winter Jackets for Shelter')).toBeInTheDocument();
    expect(screen.getByText(/Exact category match/i)).toBeInTheDocument();
  });

  it('renders PostNeedPage with natural language helper and requirement fields', () => {
    renderWithProviders(<PostNeedPage />);
    expect(screen.getByText(/Post a Community Need/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Auto-Fill with AI/i })).toBeInTheDocument();
  });

  it('renders BeneficiaryDashboardPage with assistance requests, privacy protection notice, and request form toggle', async () => {
    renderWithProviders(<BeneficiaryDashboardPage />);
    await waitFor(() => {
      expect(screen.getByText('Winter Blankets for Elderly Parents')).toBeInTheDocument();
    });
    expect(screen.getByText(/Privacy Protection/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Request Assistance/i })).toBeInTheDocument();
  });

  it('renders MoneyDonationPage with Razorpay contribution controls and verified NGO selector', async () => {
    renderWithProviders(<MoneyDonationPage />);
    await waitFor(() => {
      expect(screen.getByText(/Monetary Contribution & Digital Receipt/i)).toBeInTheDocument();
    });
    expect(screen.getByText('₹500')).toBeInTheDocument();
    expect(screen.getByText(/Razorpay Integration/i)).toBeInTheDocument();
  });

  it('renders DonateMoneyPage with presets, custom amount, dynamic QR, and va.run@ptyes UPI link', async () => {
    renderWithProviders(<DonateMoneyPage />);
    expect(screen.getByText('₹50')).toBeInTheDocument();
    expect(screen.getByText('₹100')).toBeInTheDocument();
    expect(screen.getByText('₹200')).toBeInTheDocument();
    expect(screen.getByText('₹500')).toBeInTheDocument();
    expect(screen.getByText('₹1000')).toBeInTheDocument();
    expect(screen.getByText('va.run@ptyes')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Donor Name/i), { target: { value: 'Test Donor' } });
    fireEvent.change(screen.getByLabelText(/Custom Amount/i), { target: { value: '275' } });
    fireEvent.click(screen.getByRole('button', { name: /Proceed to Payment/i }));

    await waitFor(() => {
      const openAppLink = screen.getByRole('link', { name: /Open UPI App/i });
      expect(openAppLink).toHaveAttribute(
        'href',
        'upi://pay?pa=va.run@ptyes&pn=Varun&am=275&cu=INR&tn=NEEDNEST%20Donation'
      );
    });

    expect(screen.getByRole('button', { name: /Copy UPI ID/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByAltText(/Dynamic UPI QR code for ₹275/i)).toBeInTheDocument();
    });
  });
});
