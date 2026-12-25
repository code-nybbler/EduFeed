import TopicPicker from './TopicPicker.jsx';

/** The Profile tab: who is signed in, and the topics the For you feed starts from. */
export default function ProfilePage({ account, selected, onChange }) {
  const signedIn = account && !account.isAnonymous;
  return (
    <section className="profile-page" aria-labelledby="profile-title">
      <h2 id="profile-title" className="card-title">
        Your profile
      </h2>
      <p className="topics-note">
        {signedIn
          ? `Signed in as ${account.name || account.email || 'your Google account'}.`
          : 'Your choices are kept for this visitor on this device. Sign in to use them everywhere.'}
      </p>
      <h3>Your topics</h3>
      <p className="topics-note">
        These help shape your For you feed, alongside what you like and save. Changes save automatically.
      </p>
      <TopicPicker selected={selected} onChange={onChange} />
    </section>
  );
}
