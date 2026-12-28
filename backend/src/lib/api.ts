const API_URL = process.env.NEXT_PUBLIC_API_URL;

export async function getCampaigns() {
    const response = await fetch(`${API_URL}/campaigns`);

    if (!response.ok) {
        throw new Error("Failed to fetch campaigns");
    }

    return response.json();
}