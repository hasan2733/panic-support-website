import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import ShareCards from './ShareCards';

const plan = { steps: 'Breathe slowly', contacts: '', emergency: '' };
const trusted = [{ id: 'c1', name: 'Rahim', phone: '01700000000' }];

describe('ShareCards', () => {
  beforeEach(() => localStorage.clear());

  it('preview starts with helplines only; opting in adds the plan', () => {
    render(<ShareCards uid={null} plan={plan} trustedList={trusted} />);
    expect(screen.getByText(/Share a summary card/)).toBeTruthy();
    expect(screen.queryByText(/Breathe slowly/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/My safety plan/));
    expect(screen.getByText(/Breathe slowly/)).toBeTruthy();
  });

  it('care-partner fields update the preview and persist locally', () => {
    render(<ShareCards uid={null} plan={plan} trustedList={trusted} />);
    fireEvent.change(screen.getByLabelText(/What helps me/), {
      target: { value: 'Sit near me' },
    });
    expect(screen.getAllByText(/Sit near me/).length).toBeGreaterThan(0);
    expect(localStorage.getItem('psw_care_partner_card')).toContain('Sit near me');
    expect(screen.getAllByText(/cannot be taken back/).length).toBeGreaterThan(0);
  });
});
