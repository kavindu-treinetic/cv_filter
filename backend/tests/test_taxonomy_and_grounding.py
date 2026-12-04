from app.ai.grounding import foreign_skills, locate_term, verbatim_evidence, verified_years
from app.ai.normalizer import SkillNormalizer
from app.ai.text_utils import flatten

CV = flatten("""
Jane Perera - Software Engineer
5 years of Java and Spring Boot microservices. Deployed with k8s and Docker on AWS.
Frontend work with ReactJS. Comfortable with C++ and C#. Some Go scripts. Node.js APIs.
""")


def test_taxonomy_matches_with_boundaries(taxonomy):
    keys = taxonomy.keys_in(CV)
    assert {"java", "spring boot", "kubernetes", "docker", "aws", "react", "c++", "c#", "node.js",
            "microservices"} <= keys
    assert "javascript" not in keys          # 'Java' must not become JavaScript
    assert "c" not in keys                   # bare 'C' is ambiguous -> only via aliases
    assert "go" not in keys                  # bare 'Go' is ambiguous


def test_java_does_not_match_inside_javascript(taxonomy):
    keys = taxonomy.keys_in("Skilled in JavaScript and TypeScript")
    assert "java" not in keys and {"javascript", "typescript"} <= keys


def test_normalizer_aliases_and_suffixes(taxonomy):
    n = SkillNormalizer(taxonomy)
    assert n.normalize("k8s").key == "kubernetes"
    assert n.normalize("ReactJS").key == "react"
    assert n.normalize("Python programming").key == "python"
    assert n.normalize("Postgres").key == "postgresql"
    unknown = n.normalize("Camunda")
    assert unknown.key == "camunda" and not unknown.known
    assert n.normalize("experience building distributed payment platforms at scale") is None


def test_grounding_rejects_terms_not_in_cv(taxonomy):
    assert locate_term(CV, "Terraform", "terraform", taxonomy) == []          # hallucinated
    assert locate_term(CV, "Kubernetes", "kubernetes", taxonomy)              # via alias k8s
    assert locate_term(CV, "Go", "go", taxonomy)                              # exact 'Go' present
    assert locate_term(flatten("Let's go build things"), "Go", "go", taxonomy) == []  # lowercase verb


def test_evidence_is_always_verbatim(taxonomy):
    spans = locate_term(CV, "Docker", "docker", taxonomy)
    paraphrase = verbatim_evidence(CV, "Has deep containerization knowledge with Docker", spans)
    assert paraphrase in CV and "Docker" in paraphrase
    exact = verbatim_evidence(CV, "Deployed with k8s and Docker on AWS", spans)
    assert exact == "Deployed with k8s and Docker on AWS"


def test_years_only_when_stated():
    assert verified_years("5 years of Java and Spring Boot", 5) == 5
    assert verified_years("Java and Spring Boot microservices", 5) is None
    assert verified_years("5 years of Java", 7) is None


def test_foreign_skill_detection(taxonomy):
    assert foreign_skills("You know Java and Terraform", {"java"}, taxonomy) == ["Terraform"]
    assert foreign_skills("You know Java", {"java"}, taxonomy) == []
