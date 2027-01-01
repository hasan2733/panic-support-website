import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RoleHome from './RoleHome';
import type { RoleProfile } from '../lib/roleProfile';

const updateRoleProfileMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1', displayName: 'Dr A' },
    updateRoleProfile: updateRoleProfileMock,
  }),
}));

function profile(overrides: Partial<RoleProfile> = {}): RoleProfile {
  return {
    uid: 'uid-1',
    role: 'doctor',
    verificationStatus: 'pending',
    displayName: 'Dr A',
    specialty: 'Psychiatry',
    qualification: 'MBBS, FCPS',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('RoleHome', () => {
  it('pending doctor: distinct home, pending banner, no verified claim, one 999 + Kaan', () => {
    render(
      <RoleHome profile={profile()} onTab={() => {}} onCommunity={() => {}} />,
    );
    expect(
      screen.getByRole('heading', { name: /doctor home/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/verification pending/i)).toBeInTheDocument();
    expect(screen.getByText(/not verified yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/^verified doctor$/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /999/ })).toHaveLength(1);
    expect(
      screen.getAllByRole('link', { name: /Kaan Pete Roi/i }),
    ).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: /open community/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /calm tools/i }),
    ).toBeInTheDocument();
  });

  it('verified psychologist: verified banner and psychologist heading', () => {
    render(
      <RoleHome
        profile={profile({
          role: 'psychologist',
          verificationStatus: 'verified',
          displayName: 'P A',
          specialty: 'Clinical psychology',
          qualification: 'MSc',
        })}
        onTab={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: /psychologist home/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^verified psychologist$/i)).toBeInTheDocument();
    expect(screen.queryByText(/verification pending/i)).not.toBeInTheDocument();
  });

  it('rejected: not-approved banner with the rejection note, no verified claim', () => {
    render(
      <RoleHome
        profile={profile({
          verificationStatus: 'rejected',
          rejectionNote: 'Qualification could not be confirmed.',
        })}
        onTab={() => {}}
      />,
    );
    expect(screen.getByText(/verification not approved/i)).toBeInTheDocument();
    expect(screen.getByText(/could not be confirmed/i)).toBeInTheDocument();
    expect(screen.queryByText(/^verified doctor$/i)).not.toBeInTheDocument();
  });

  it('profile fields are editable and save through updateRoleProfile', async () => {
    updateRoleProfileMock.mockClear();
    render(<RoleHome profile={profile()} onTab={() => {}} />);
    fireEvent.change(
      screen.getByLabelText(/specialty/i, { selector: 'input' }),
      {
        target: { value: 'Child psychiatry' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await waitFor(() =>
      expect(updateRoleProfileMock).toHaveBeenCalledWith({
        displayName: 'Dr A',
        specialty: 'Child psychiatry',
        qualification: 'MBBS, FCPS',
      }),
    );
    expect(await screen.findByText(/profile saved/i)).toBeInTheDocument();
  });
});
